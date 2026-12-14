import httpx
from fastapi.testclient import TestClient

from app.main import create_app
from app.schemas.contracts import ChangePlan
from app.services.gemini import AgentError
from app.services.settings import Settings
from tests.unit.test_agents import ScriptModel, extract, kb_mock, req

TOKEN = "test-only-consultant-token"


def test_operator_lifecycle_and_complete_followup(tmp_path):
    def responses(lines, schema):
        if schema is ChangePlan:
            return {
                "decisions": [
                    {
                        "action": "modified",
                        "previous_id": "R001",
                        "followup_id": "R001",
                        "rationale": "Insurance is now required.",
                    },
                    {
                        "action": "removed",
                        "previous_id": "R002",
                        "followup_id": "R002",
                        "rationale": "Client removed phone work.",
                    },
                    {
                        "action": "added",
                        "followup_id": "R003",
                        "rationale": "New export work.",
                    },
                    {
                        "action": "out_of_scope",
                        "followup_id": "R004",
                        "rationale": "Map is deferred.",
                    },
                ]
            }
        if "insurance" in " ".join(lines):
            return extract(
                req(1, "Custom: add insurance.", explicitly_custom=True),
                req(2, "Drop phone support.", explicitly_excluded=True),
                req(3, "Daily CSV export.", explicitly_custom=True),
                req(4, "Exclude map.", explicitly_excluded=True),
            )
        return extract(
            req(1, "Vendor form.", explicitly_custom=True),
            req(2, "Phone support."),
            req(3, "Keep staff review.", explicitly_custom=True),
        )

    api = create_app(
        Settings(token=TOKEN, db=tmp_path / "state.sqlite"),
        ScriptModel(responses),
        httpx.MockTransport(kb_mock),
    )
    with TestClient(api) as c:
        base = "/api/v1/meetings"
        assert c.post(base, json={}).status_code == 401
        c.headers["Authorization"] = "Bearer " + TOKEN
        assert c.post(base, json={}).status_code == 422
        assert c.get(base + "/missing").status_code == 404
        meeting = {
            "title": "Demo",
            "transcript": "Owner: Vendor form.\nPhone support.\nKeep staff review.",
            "source": "simulated",
        }
        key = c.post(base, json=meeting).json()["id"]
        link = base + "/" + key
        assert c.post(link + "/proposal").status_code == 409
        assert c.get(link + "/scope-changes").status_code == 404
        assert c.post(link + "/analyze").status_code == 200
        original = c.post(link + "/proposal").json()
        assert original["version"] == 1 and original["status"] == "draft"
        assert c.get(link + "/client-proposal").status_code == 409
        assert (
            c.post(
                link + "/reject", json={"version": 1, "note": "Please revise."}
            ).status_code
            == 200
        )
        assert c.get(link + "/client-proposal").status_code == 409
        assert c.post(link + "/proposal?regenerate=true").json()["version"] == 2
        edited = c.patch(
            link + "/proposal",
            json={
                "version": 2,
                "summary": "Updated presentation.",
                "assumptions": ["Test access supplied."],
                "exclusions": ["Billing excluded."],
                "note": "Review complete.",
            },
        )
        assert edited.status_code == 201 and edited.json()["version"] == 3
        assert c.post(link + "/approve", json={"version": 2}).status_code == 409
        assert c.get(link + "/proposal/1").json()["status"] == "rejected"
        assert c.post(link + "/approve", json={"version": 3}).status_code == 200
        assert (
            "Updated presentation."
            in c.get(link + "/client-proposal").json()["markdown"]
        )
        followup = {
            "title": "Revision",
            "transcript": "Owner: Custom: add insurance.\nDrop phone support.\nDaily CSV export.\nExclude map.",
            "source": "simulated",
            "baseline_version": 3,
        }
        assert (
            c.post(
                link + "/follow-up", json={**followup, "baseline_version": 1}
            ).status_code
            == 409
        )
        revised = c.post(link + "/follow-up", json=followup)
        assert revised.status_code == 201, revised.text
        report = c.get(link + "/scope-changes").json()
        assert [r["action"] for r in report["changes"]] == [
            "modified",
            "removed",
            "added",
            "out_of_scope",
        ]
        assert report["additional"]["high"] > 0
        assert "Keep staff review." in revised.json()["markdown"]["scope"]
        assert revised.json()["markdown"]["scope_changes"]
        assert c.get(link + "/client-proposal").status_code == 409
        assert c.post(link + "/approve", json={"version": 4}).status_code == 200
        assert c.get(link + "/client-proposal").json()["version"] == 4
        detail = c.get(link).json()
        assert (
            len(detail["versions"]) == 4
            and detail["followups"][0]["meeting"] == followup
        )
        assert [r["event"] for r in detail["audit"]][-2:] == [
            "followup_drafted",
            "approved",
        ]
    with TestClient(api) as restarted:
        assert (
            restarted.get(
                link + "/client-proposal", headers={"Authorization": "Bearer " + TOKEN}
            ).json()["version"]
            == 4
        )


def test_provider_error_does_not_publish_or_persist_partial_analysis(tmp_path):
    def fail(*_):
        raise AgentError("gemini_http", 429)

    api = create_app(
        Settings(token=TOKEN, db=tmp_path / "state.sqlite"), ScriptModel(fail)
    )
    with TestClient(api, headers={"Authorization": "Bearer " + TOKEN}) as c:
        base = "/api/v1/meetings"
        key = c.post(
            base, json={"title": "Problem", "transcript": "Client: We want an app."}
        ).json()["id"]
        response = c.post(f"{base}/{key}/analyze")
        assert response.status_code == 503 and response.json()["stage"] == "gemini_http"
        assert c.get(f"{base}/{key}").json()["analyzed"] is False
        assert c.post(f"{base}/{key}/proposal").status_code == 409

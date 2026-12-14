import time

from fastapi.testclient import TestClient

from app.config.settings import Config
from app.main import create_app
from app.scraping.source import Source
from tests.unit.test_source import HTML, SITEMAP, XML


def test_service(tmp_path, monkeypatch):
    current = [XML]

    async def get(self, url):
        return (current[0] if url == SITEMAP else HTML).encode()

    monkeypatch.setattr(Source, "get", get)
    api = create_app(
        Config(data=tmp_path, key="", gemini_key="", admin="test", images=0)
    )
    headers = {"X-Admin-Token": "test"}
    with TestClient(api, base_url="http://test/api/v1/") as c:

        def ingest():
            assert c.post("ingest", headers=headers, json={}).status_code == 202
            for _ in range(500):
                stats = c.get("health").json()["ingest"]
                if stats["phase"] != "running":
                    assert stats["phase"] == "finished"
                    return stats
                time.sleep(0.03)
            raise AssertionError("timeout")

        assert c.post("ingest").status_code == 403
        assert ingest()["saved"] == 1
        assert c.get("articles/123").json()["text"] == "Body"
        assert ingest()["pending"] == 0
        current[0] = XML.replace(">1<", ">2<")
        assert ingest()["saved"] == 1
        current[0] = XML.replace("123", "456")
        assert ingest()["deleted"] == 1
        assert c.get("articles/123").status_code == 404
        assert (
            c.post("chat", json={"question": "x", "image_base64": "abcd"}).status_code
            == 422
        )
        reply = c.post("chat", json={"question": "Where is the custom mailbox?"}).json()
        assert not reply["citations"] and reply["escalation_id"]
        data = {
            "escalation_id": reply["escalation_id"],
            "response": "Custom mailbox settings appear under Email preferences.",
        }
        assert c.post("feedback", json=data).status_code == 403
        assert not c.post("feedback", json=data, headers=headers).json()["approved"]
        assert (
            c.get("feedback", headers=headers).json()[0]["response"] == data["response"]
        )
        approved = c.post(
            "feedback", json=dict(**data, approved=True), headers=headers
        ).json()
        assert c.get("articles/" + approved["article_id"]).status_code == 200
        assert (
            api.state.brain.index.search("custom mailbox")[0]["article"]
            == approved["article_id"]
        )
        c.post("feedback", json=data, headers=headers)
        assert c.get("articles/" + approved["article_id"]).status_code == 404


def test_resume_job(tmp_path, monkeypatch):
    from app.ingestion.state import State

    db = State(tmp_path / "processed")
    with db.db:
        db.db.execute(
            "INSERT INTO runs VALUES(1,?)", ('{"phase":"running","limit":1}',)
        )
    db.db.close()

    async def get(self, url):
        return (XML if url == SITEMAP else HTML).encode()

    monkeypatch.setattr(Source, "get", get)
    api = create_app(
        Config(data=tmp_path, key="", gemini_key="", admin="", daily=False, images=0)
    )
    with TestClient(api) as c:
        for _ in range(500):
            health = c.get("/api/v1/health").json()
            if health["ingest"]["phase"] == "finished":
                break
            time.sleep(0.03)
        assert health["ingest"]["saved"] == 1 and health["indexed"] == 1

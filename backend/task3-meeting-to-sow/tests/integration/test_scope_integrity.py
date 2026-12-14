import pytest
from fastapi.testclient import TestClient

from app.agents.estimation_engineer.agent import EstimationEngineer
from app.agents.proposal_writer.agent import ProposalWriter
from app.human_review.store import Store
from app.main import create_app
from app.schemas.contracts import (
    BusinessRequirements,
    Citation,
    ClarificationQuestions,
    Evidence,
    ExistingFeatureMatch,
    ExistingFeatureMatches,
    FunctionalRequirements,
    MeetingAnalysis,
    MeetingInput,
    Requirement,
)
from app.services.settings import Settings


@pytest.fixture
def plan():
    rows = [
        Requirement(
            id=key,
            kind="functional",
            description=desc,
            explicitly_excluded=mode == "not_applicable",
            evidence=[Evidence(turn=i, quote=desc)],
        )
        for i, (key, desc, mode) in enumerate(
            [
                ("R003", "Business profiles", "existing"),
                ("R004", "Category search", "configuration"),
                ("R005", "Review system for businesses", "unsupported"),
                ("R006", "Custom CRM connector", "custom"),
                ("R007", "Payment integration", "not_applicable"),
            ],
            1,
        )
    ]
    analysis = MeetingAnalysis(
        business=BusinessRequirements(goals=[]),
        requirements=FunctionalRequirements(functional=rows, nonfunctional=[]),
        clarifications=ClarificationQuestions(questions=[]),
        constraints=[],
        chunk_count=1,
    )
    modes = ["existing", "configuration", "unsupported", "custom", "not_applicable"]
    matches = ExistingFeatureMatches(
        matches=[
            ExistingFeatureMatch(
                requirement_id=r.id,
                mode=mode,
                explanation="Fixture classification",
                citations=[
                    Citation(
                        article="123",
                        title="Source",
                        url="https://example.test/article",
                    )
                ]
                if i < 2
                else [],
                excerpts=["Verified feature excerpt."] if i < 2 else [],
            )
            for i, (r, mode) in enumerate(zip(rows, modes, strict=True))
        ]
    )
    estimates = EstimationEngineer().estimate(analysis, matches)
    return ProposalWriter().write(
        "Business Directory Website", analysis, matches, estimates
    )


def test_unsupported_reviews_are_discovery_only(plan):
    scope = plan.proposal.scope
    assert scope.included == ["R003", "R004", "R006"]
    assert scope.requirement_status == {
        "R003": "existing",
        "R004": "configuration",
        "R005": "discovery_required",
        "R006": "new_development",
        "R007": "excluded",
    }
    assert [t.kind for t in plan.estimates.tasks if t.requirement_id == "R005"] == [
        "discovery"
    ]
    assert [t.kind for t in plan.estimates.tasks if t.requirement_id == "R003"] == [
        "verification"
    ]
    assert not any(t.requirement_id == "R007" for t in plan.estimates.tasks)
    assert any("R005" in line for line in scope.exclusions)


@pytest.mark.parametrize(
    "defect", ["total", "unknown_requirement", "unsafe_task", "dependency"]
)
def test_writer_fails_closed_for_inconsistent_estimates(plan, defect):
    estimates = plan.estimates
    if defect == "total":
        estimates.total.high += 1
    if defect == "unknown_requirement":
        estimates.tasks[0].requirement_id = "R999"
    if defect == "unsafe_task":
        estimates.tasks[0].kind = "custom"
    if defect == "dependency":
        estimates.tasks[0].dependencies = ["missing"]
    with pytest.raises(ValueError):
        ProposalWriter().write("Directory", plan.analysis, plan.knowledge, estimates)


def test_legacy_draft_cannot_be_approved_and_regeneration_preserves_history(
    plan, tmp_path
):
    path = tmp_path / "scope.sqlite"
    store = Store(path)
    key = store.create(
        MeetingInput(title="Directory", transcript="Client: We need a directory.")
    )
    store.save_analysis(key, 0, plan)
    legacy = plan.model_copy(deep=True)
    legacy.proposal.scope.included.append("R005")
    store.draft(key, 1, legacy)
    with TestClient(
        create_app(Settings(token="fixture-token", db=path)),
        headers={"Authorization": "Bearer fixture-token"},
    ) as c:
        path = "/api/v1/meetings/" + key
        assert c.post(path + "/approve", json={"version": 1}).status_code == 409
        assert c.get(path + "/client-proposal").status_code == 409
        new = c.post(path + "/proposal?regenerate=true").json()
        assert (
            new["version"] == 2
            and "R005" not in new["content"]["proposal"]["scope"]["included"]
        )
        assert (
            "R005"
            in c.get(path + "/proposal/1").json()["content"]["proposal"]["scope"][
                "included"
            ]
        )
        assert c.post(path + "/approve", json={"version": 1}).status_code == 409
        patch = {
            "version": 2,
            "summary": "Directory plan",
            "assumptions": ["Admin access"],
            "exclusions": ["Exclude R003 from implementation."],
        }
        assert c.patch(path + "/proposal", json=patch).status_code == 409
        assert c.post(path + "/approve", json={"version": 2}).status_code == 200
        assert c.get(path + "/client-proposal").json()["version"] == 2

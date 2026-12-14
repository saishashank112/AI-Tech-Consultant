import asyncio
from pathlib import Path

import httpx
import pytest
from pydantic import ValidationError

from app.agents.estimation_engineer.agent import EstimationEngineer
from app.agents.knowledge_consultant.agent import (
    FeatureDecisions,
    KnowledgeBrain,
    KnowledgeConsultant,
)
from app.agents.proposal_writer.agent import ProposalWriter
from app.agents.requirement_analyst.agent import RequirementAnalyst
from app.change_detection.agent import ScopeChangeAnalyst
from app.proposal_generation.markdown import render
from app.schemas.contracts import ChangePlan, Extraction, HourEstimates, MeetingInput
from app.services.gemini import AgentError, Gemini
from app.transcript_processing.turns import split_turns, windows


class ScriptModel:
    def __init__(self, callback):
        self.callback = callback

    async def generate(self, instruction, data, schema):
        return schema.model_validate(self.callback(data, schema))


def req(turn, text, **kwargs):
    return {
        "kind": "functional",
        "description": text,
        "evidence": [{"turn": turn, "quote": text}],
        **kwargs,
    }


def extract(*rows):
    return {"requirements": list(rows), "questions": [], "constraints": []}


def test_long_transcript_and_duplicate_references():
    transcript = "\n".join(
        "Owner: A searchable CSV import. " + "sample words " * 14 for _ in range(40)
    )
    turns = split_turns(transcript, 800)
    chunks = windows(turns, 800, 2)
    assert len(chunks) > 4
    assert {t.id for chunk in chunks for t in chunk} == set(range(1, 41))
    assert all(len("\n".join(t.render() for t in group)) <= 800 for group in chunks)

    def callback(lines, schema):
        assert schema is Extraction
        return extract(
            *(
                req(int(line.split("]")[0][1:]), "A searchable CSV import.")
                for line in lines
            )
        )

    analysis = asyncio.run(
        RequirementAnalyst(ScriptModel(callback), 800, 2).analyze(transcript)
    )
    assert [row.id for row in analysis.all_requirements()] == ["R001"]
    assert {item.turn for item in analysis.all_requirements()[0].evidence} == set(
        range(1, 41)
    )


def test_invalid_structured_output_and_evidence():
    with pytest.raises(ValidationError):
        HourEstimates(low=10, high=1)
    with pytest.raises(ValidationError):
        MeetingInput(title="Invalid", transcript="a")
    with pytest.raises(AgentError, match="invalid_transcript_evidence"):
        asyncio.run(
            RequirementAnalyst(
                ScriptModel(lambda *_: extract(req(1, "made up"))), 8500, 1
            ).analyze("Client: Real requirement")
        )


def test_gemini_contract():
    def mock(request):
        import json

        payload = json.loads(request.content)
        assert request.headers["x-goog-api-key"] == "synthetic"
        grammar = payload["generationConfig"]["responseJsonSchema"]
        assert grammar["$defs"]["RequirementCandidate"]["properties"]["kind"]["enum"]
        assert "maxItems" not in grammar["properties"]["requirements"]
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {"content": {"parts": [{"text": json.dumps(extract())}]}}
                ],
                "usageMetadata": {"totalTokenCount": 17},
            },
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(mock)) as http:
            model = Gemini(http, "synthetic", "gemini-3.1-flash-lite", measure=True)
            assert (await model.generate("Extract", [], Extraction)).requirements == []
            assert model.metrics[0]["tokens"] == 17

    asyncio.run(run())


URL = "https://support.brilliantdirectories.com/support/solutions/articles/123-demo"


def kb_mock(request):
    if request.url.path.endswith("/chat"):
        import json

        question = json.loads(request.content)["question"]
        if "unavailable" in question:
            return httpx.Response(503)
        return httpx.Response(
            200,
            json={
                "answer": "Import the category CSV. [1]",
                "reason": None,
                "escalation_id": None,
                "citations": [
                    {"article": "123", "title": "Category import", "url": URL}
                ],
            },
        )
    assert request.url.path.endswith("/articles/123")
    return httpx.Response(
        200,
        json={
            "id": "123",
            "title": "Category import",
            "url": URL,
            "text": "Instructions\nImport the category CSV.",
        },
    )


def test_knowledge_estimation_and_writer():
    async def run():
        def respond(_, schema):
            if schema is FeatureDecisions:
                return {
                    "decisions": [{"requirement_id": "R001", "mode": "configuration"}]
                }
            return extract(
                req(1, "Import categories.", product_query="category CSV"),
                req(2, "Custom connector.", explicitly_custom=True),
                req(3, "Investigate hardware.", product_query="unavailable"),
                req(4, "Exclude video.", explicitly_excluded=True),
            )

        model = ScriptModel(respond)
        analysis = await RequirementAnalyst(model, 8500, 2).analyze(
            "Client: Import categories.\nCustom connector.\nInvestigate hardware.\nExclude video."
        )
        async with httpx.AsyncClient(transport=httpx.MockTransport(kb_mock)) as http:
            match = await KnowledgeConsultant(
                model, KnowledgeBrain(http, "http://localhost:8001"), 2
            ).consult(analysis)
        assert [value.mode for value in match.matches] == [
            "configuration",
            "custom",
            "unsupported",
            "not_applicable",
        ]
        assert match.matches[0].citations[0].url == URL
        estimate = EstimationEngineer().estimate(analysis, match)
        assert {task.kind for task in estimate.tasks} == {
            "configuration",
            "custom",
            "verification",
            "discovery",
        }
        assert estimate.total.high == sum(task.hours.high for task in estimate.tasks)
        assert estimate.tasks[1].dependencies == ["R001-01"]
        proposal = ProposalWriter().write("Demo", analysis, match, estimate)
        docs = render(proposal, None)
        assert "<" + URL + ">" in docs["proposal"]
        assert "Exclude video." in docs["scope"]
        assert "commitments require separate agreement" in docs["proposal"]

    asyncio.run(run())


def test_change_plan_must_cover_all_followup_requirements():
    async def run():
        model = ScriptModel(
            lambda _, schema: (
                {"decisions": []}
                if schema is ChangePlan
                else extract(req(1, "Add map."))
            )
        )
        analysis = await RequirementAnalyst(model, 8500, 2).analyze("Client: Add map.")
        with pytest.raises(AgentError, match="incomplete_change_plan"):
            await ScopeChangeAnalyst(model).compare(analysis, analysis)

    asyncio.run(run())


def test_role_play_and_rubric_exist():
    import json

    cases = json.loads(Path("tests/evaluation/cases.json").read_text())
    assert len({case["id"] for case in cases}) >= 20
    assert {case["scenario"] for case in cases} == {
        "marketplace",
        "association",
        "booking",
        "followup",
    }
    assert len(list(Path("data/transcripts").glob("*.txt"))) == 4


def test_broad_claims_cannot_be_inferred_from_a_settings_excerpt():
    from app.agents.knowledge_consultant.agent import needs_acceptance_review
    from app.schemas.contracts import Requirement

    assert needs_acceptance_review(
        Requirement(id="R001", **req(1, "Only staff can change member levels."))
    )
    assert needs_acceptance_review(
        Requirement(id="R002", **req(1, "Visitors submit a form and staff review it."))
    )
    nonfunctional = req(1, "Pages must work on phones.")
    nonfunctional["kind"] = "nonfunctional"
    assert needs_acceptance_review(Requirement(id="R003", **nonfunctional))
    assert not needs_acceptance_review(
        Requirement(
            id="R004", **req(1, "Import categories and subcategories from CSV.")
        )
    )

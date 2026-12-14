import asyncio
import json
from pathlib import Path

import pytest

from app.chatbot.rag import respond
from app.ingestion.state import Article, State
from app.retrieval.member_workflows import member_workflows
from app.vector_store.index import Index

CASES = [
    ("How does a provider join a directory?", ("registration",)),
    (
        "How can a new professional get listed?",
        ("self_service_listing", "listing_visibility"),
    ),
    ("How do service providers create an account?", ("registration",)),
    (
        "How can members publish their business information?",
        ("self_service_listing", "listing_visibility"),
    ),
    ("How do I become visible in a directory search?", ("listing_visibility",)),
    ("How can a business owner add their profile?", ("self_service_listing",)),
    (
        "How can someone sign up and create a listing?",
        ("registration", "self_service_listing"),
    ),
    ("How do I import business listings with CSV?", ()),
    ("How can users register using a retinal scan?", ()),
    ("Can I guarantee a listing is publicly visible without admin approval?", ()),
    (
        "A new service provider visits a directory website for the first time. How can they get an account and publish their business information so customers can find them?",
        ("registration", "self_service_listing", "listing_visibility"),
    ),
]


@pytest.mark.parametrize(("question", "expected"), CASES)
def test_paraphrase_routes(question, expected):
    assert member_workflows(question) == expected


@pytest.fixture
def idx(tmp_path: Path):
    state = State(tmp_path)
    for key, text in {
        "12000068749": "Visitors open the directory join page, choose a membership plan, and sign up by filling out the form.",
        "12000090343": "Members complete their company listing profile and contact details in the dashboard after signup.",
        "12000049274": "This setting determines whether these members are searchable on the website. If YES, members appear in search results for permitted visitors. If NO, they do not appear in search results.",
        "12000010781": 'Select "On Hold, Requires Admin Approval" When this option is chosen, members are not visible until the admin manually approves them.',
        "12000100253": "Administrators import business listings in bulk with Instant Business Data.",
    }.items():
        state.save(
            Article(
                id=key,
                title="Workflow fixture",
                category="Fixture",
                text=text,
                url="https://support.brilliantdirectories.com/support/solutions/articles/"
                + key,
            )
        )
    index = Index(state)
    index.sync()
    yield index
    state.db.close()


def run(index, question):
    class Model:
        async def ask(self, _, content):
            passage = json.loads(content[0]["text"])["passages"][0]
            return json.dumps({"evidence": [{"source": 1, "quote": passage["text"]}]})

    async def retrieve(q):
        return index.search(q), None

    return asyncio.run(respond(question, None, Model(), retrieve))


def test_combined_context_has_separate_visibility_and_approval(idx):
    question = CASES[-1][0]
    hits = idx.search(question)
    assert {h["chunk_id"] for h in hits} == {
        "12000068749:0",
        "12000090343:0",
        "12000049274:0",
        "12000010781:0",
    }
    reply = run(idx, question)
    assert reply["reason"] is None
    assert len(reply["citations"]) == 4
    assert "not visible until the admin manually approves" in reply["answer"]
    assert "can't verify this directory's settings" in reply["answer"]
    assert "Instant Business Data" not in reply["answer"]


def test_missing_visibility_part_retains_supported_parts(idx):
    for key in ("12000010781", "12000049274"):
        idx.col.delete(where={"article": key})
    reply = run(idx, CASES[-1][0])
    assert reply["reason"] == "insufficient_evidence"
    assert {c["article"] for c in reply["citations"]} == {"12000068749", "12000090343"}
    assert "couldn't verify all publication or approval requirements" in reply["answer"]
    assert "publication permissions" in run(idx, CASES[4][0])["answer"]


def test_visibility_guarantee_abstains_instead_of_quoting_verification(idx):
    result = run(
        idx, "Can I guarantee a listing is publicly visible without admin approval?"
    )
    assert result["reason"] == "insufficient_evidence"
    assert not result["citations"]
    assert "approval can be skipped" in result["answer"]

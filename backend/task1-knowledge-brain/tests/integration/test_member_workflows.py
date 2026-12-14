import asyncio
import json

import pytest

from app.chatbot.rag import respond
from app.ingestion.state import Article, State
from app.retrieval.member_workflows import member_workflows
from app.vector_store.index import Index

REG = "How can users register on a Brilliant Directories website?"
LISTING = "How can businesses create their own business listings?"
BOTH = "How can users register and create their own business listings?"
IMPORT = "How do I import listings with Instant Business Data?"
UNSUPPORTED = "How can users register using a retinal scan?"


@pytest.fixture
def index(tmp_path):
    state = State(tmp_path)
    for article, title, body in [
        (
            "12000068749",
            "Join page",
            "Visitors open the join page and select a public membership plan to sign up.",
        ),
        (
            "12000090343",
            "Complete a Profile",
            "After signup, members complete the company listing profile in their member dashboard.",
        ),
        (
            "12000100253",
            "Instant Business Data",
            "Administrators use Instant Business Data to import business listings in bulk.",
        ),
    ]:
        state.save(
            Article(
                id=article,
                title=title,
                category="Test fixture",
                text=body,
                url="https://support.brilliantdirectories.com/support/solutions/articles/"
                + article,
            )
        )
    idx = Index(state)
    idx.sync()
    yield idx
    state.db.close()


def test_registration_retrieval(index):
    hits = index.search(REG)
    assert hits[0]["chunk_id"] == "12000068749:0"
    assert hits[0]["url"].endswith("/12000068749")


def test_self_service_listing_retrieval(index):
    assert [h["article"] for h in index.search(LISTING)] == ["12000090343"]


def test_import_is_separate(index):
    assert not member_workflows(IMPORT)
    assert index.search(IMPORT)[0]["article"] == "12000100253"
    result = reply(LISTING, index.search(IMPORT), [1])
    assert result["reason"] == "insufficient_evidence" and not result["citations"]


def reply(question, hits, selected):
    class Model:
        async def ask(self, *_):
            return json.dumps(
                {
                    "evidence": [
                        {"source": i, "quote": hits[i - 1]["text"]} for i in selected
                    ]
                }
            )

    async def retrieve(_):
        return hits, None

    return asyncio.run(respond(question, None, Model(), retrieve))


def test_unsupported_registration_is_not_rewritten(index):
    assert not member_workflows(UNSUPPORTED)
    result = reply(UNSUPPORTED, index.search(UNSUPPORTED), [])
    assert result["reason"] in {"insufficient_evidence", "no_matches"}
    assert not result["citations"]


def test_multi_part_needs_both_sources(index):
    hits = index.search(BOTH)
    assert {h["article"] for h in hits} == {"12000068749", "12000090343"}

    class Model:
        async def ask(self, _, content):
            part = json.loads(content[0]["text"])
            text = part["passages"][0]["text"]
            evidence = [{"source": 1, "quote": text}]
            if "listings" in part["question"] and self.abstain:
                evidence = []
            return json.dumps({"evidence": evidence})

    async def retrieve(_):
        return hits, None

    model = Model()
    model.abstain = True
    assert (
        asyncio.run(respond(BOTH, None, model, retrieve))["reason"]
        == "insufficient_evidence"
    )
    model.abstain = False
    result = asyncio.run(respond(BOTH, None, model, retrieve))
    assert result["reason"] is None and len(result["citations"]) == 2


def test_missing_member_index_is_not_replaced_by_import(index):
    index.col.delete(where={"article": "12000090343"})
    assert index.search(LISTING) == []
    assert index.search(BOTH) == []
    assert reply(LISTING, [], [])["reason"] == "no_matches"

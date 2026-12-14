import asyncio
import json

import pytest

from app.chatbot.rag import grounded, respond


def hit(article, text):
    return {
        "article": article,
        "title": "Article " + article,
        "url": "https://support.brilliantdirectories.com/support/solutions/articles/"
        + article,
        "text": text,
    }


CSV = hit(
    "5000558401", "Navigate to Members >> Member Categories select Import Categories:"
)
MAIL = hit("5000558363", "Create your mailbox in Domain Manager.")
DESIGN = hit("12000000001", "Open Design Settings to configure your directory.")


@pytest.mark.parametrize(
    ("question", "article", "field"),
    [
        ("How do I import categories from a CSV?", CSV, "text"),
        ("Where do I create a new email mailbox?", MAIL, "quote"),
        ("How do I configure the directory design?", DESIGN, "quote"),
    ],
)
def test_grounded_question(question, article, field):
    class Model:
        async def ask(self, system, content):
            context = json.loads(content[0]["text"])
            assert context["question"] == question
            assert context["passages"][0]["text"] == article["text"]
            return json.dumps({"evidence": [{"source": 1, field: article["text"]}]})

    async def retrieve(query):
        assert query == question
        return [article], None

    result = asyncio.run(respond(question, None, Model(), retrieve))
    assert result["reason"] is None
    assert result["citations"][0]["article"] == article["article"]
    assert result["citations"][0]["url"] == article["url"]


@pytest.mark.parametrize(
    ("item", "reason"),
    [
        (
            {"source": 1, "quote": "A quote not present in the retrieved chunk"},
            "invalid_quote",
        ),
        ({"source": 1}, "invalid_evidence"),
        ({"quote": CSV["text"]}, "invalid_evidence"),
        ({"source": 2, "quote": MAIL["text"]}, "invalid_source"),
        ({"source": "1", "quote": CSV["text"]}, "invalid_evidence"),
        ({"source": 1, "quote": CSV["text"], "text": CSV["text"]}, "invalid_evidence"),
    ],
)
def test_reject_invalid_citations(item, reason):
    result = grounded(json.dumps({"evidence": [item]}), [CSV])
    assert result["reason"] == reason and not result["citations"]


def test_multiple_retrieved_articles():
    result = grounded(
        json.dumps(
            {
                "evidence": [
                    {"source": 2, "quote": MAIL["text"]},
                    {"source": 1, "quote": CSV["text"]},
                ]
            }
        ),
        [CSV, MAIL],
    )
    assert [s["article"] for s in result["citations"]] == [
        MAIL["article"],
        CSV["article"],
    ]
    assert result["answer"] == MAIL["text"] + " [1]\n" + CSV["text"] + " [2]"


@pytest.mark.parametrize(
    ("hits", "reason"), [([], "no_matches"), ([CSV], "insufficient_evidence")]
)
def test_unsupported_question(hits, reason):
    class Model:
        async def ask(self, *_):
            assert hits
            return '{"evidence":[]}'

    async def retrieve(_):
        return hits, None

    result = asyncio.run(
        respond("What is next week's forecast on Neptune?", None, Model(), retrieve)
    )
    assert result["reason"] == reason and not result["citations"]

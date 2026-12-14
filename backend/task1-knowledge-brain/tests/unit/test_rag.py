import asyncio

from app.chatbot.rag import grounded, respond

HITS = [
    {
        "article": "123",
        "url": "https://example.org",
        "title": "Mail",
        "text": "Click the Inbox button.",
    }
]
RAW = '{"evidence":[{"source":1,"quote":"Click the Inbox button."}]}'


def test_grounding():
    assert grounded(RAW, HITS)["citations"][0]["url"] == HITS[0]["url"]
    for raw in (
        RAW.replace("1", "2"),
        RAW.replace("Inbox", "Delete"),
        "bad",
        '{"evidence":[]}',
    ):
        assert not grounded(raw, HITS)["citations"]


def test_vision():
    class Fake:
        async def ask(self, system, content):
            if len(content) == 1:
                return "Inbox"
            assert sum(c["type"] == "image" for c in content) == 2
            return RAW

    async def lookup(q):
        assert q == "where Inbox"
        return HITS, b"GIF89a"

    assert asyncio.run(respond("where", b"GIF89a", Fake(), lookup))["answer"].endswith(
        "[1]"
    )

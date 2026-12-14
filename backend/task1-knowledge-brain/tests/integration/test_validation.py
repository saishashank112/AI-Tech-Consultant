"""Isolated API failure and synchronization drills. No Claude requests."""

import asyncio
import time
from threading import Event

import pytest
from fastapi.testclient import TestClient

from app.config.settings import Config
from app.main import create_app
from app.scraping.source import SITEMAP, Source
from tests.unit.test_source import HTML, XML

ADMIN = {"X-Admin-Token": "isolated-test"}


@pytest.fixture
def client(tmp_path):
    config = Config(
        data=tmp_path,
        admin="isolated-test",
        key="",
        gemini_key="",
        images=0,
        daily=False,
    )
    with TestClient(create_app(config), base_url="http://test/api/v1/") as c:
        yield c


@pytest.mark.parametrize(
    ("method", "path"), [("POST", "ingest"), ("GET", "feedback"), ("POST", "feedback")]
)
def test_admin(client, method, path):
    for headers in ({}, {"X-Admin-Token": "wrong"}):
        r = client.request(method, path, headers=headers)
        assert r.status_code == 403
        assert "isolated-test" not in r.text


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("chat", {"question": "  "}),
        ("chat", {"question": "x" * 2001}),
        ("chat", {"question": "help", "image_base64": "%%%%"}),
        ("ingest", {"limit": 0}),
        ("ingest", {"limit": 10001}),
        ("ingest", {"url": "invalid"}),
        (
            "feedback",
            {
                "escalation_id": "a" * 32,
                "response": "test response",
                "approved": "true",
            },
        ),
        ("feedback", {"escalation_id": "invalid", "response": "test response"}),
    ],
)
def test_invalid(client, path, body):
    r = client.post(path, json=body, headers=ADMIN)
    expected = (
        "Invalid or oversized screenshot" if "image_base64" in body else "Invalid input"
    )
    assert r.status_code == 422 and r.json() == {"detail": expected}
    assert client.get("health").status_code == 200


def test_http_edges(client):
    assert (
        client.post(
            "chat", content=b"{", headers={"Content-Type": "application/json"}
        ).status_code
        == 422
    )
    assert client.get("feedback?offset=bad", headers=ADMIN).status_code == 422
    assert (
        client.post(
            "feedback",
            headers=ADMIN,
            json={"escalation_id": "a" * 32, "response": "Long enough"},
        ).status_code
        == 404
    )
    assert client.get("articles/unknown").status_code == 404
    assert client.get("ingest").status_code == 405


def wait_job(c):
    until = time.monotonic() + 90
    while time.monotonic() < until:
        job = c.get("health").json()["ingest"]
        if job["phase"] != "running":
            return job
        time.sleep(0.05)
    pytest.fail("job timeout")


def test_recovery_and_vector_lifecycle(client, monkeypatch):
    release = Event()
    feed = XML
    content = "Alpha mailbox settings old text. " * 80

    async def fetch(self, url):
        if url == SITEMAP:
            while not release.is_set():
                await asyncio.sleep(0.01)
            return feed.encode()
        return HTML.replace("Body", content).encode()

    monkeypatch.setattr(Source, "get", fetch)

    def start():
        assert client.post("ingest", headers=ADMIN, json={}).status_code == 202

    start()
    try:
        assert client.post("ingest", headers=ADMIN, json={}).status_code == 409
    finally:
        release.set()
    assert wait_job(client)["saved"] == 1
    index = client.app.state.brain.index

    def documents():
        return index.col.get(
            where={"article": "123"}, include=["documents", "metadatas"]
        )

    original = documents()
    assert len(original["ids"]) > 1 and "Alpha" in original["documents"][0]
    assert index.search("Alpha mailbox settings")[0]["article"] == "123"
    feed = "<urlset/>"
    start()
    assert wait_job(client)["phase"] == "failed"
    assert sorted(documents()["ids"]) == sorted(original["ids"])
    assert client.get("articles/123").status_code == 200
    feed = XML.replace(">1<", ">2<")
    content = "Beta website category management"
    start()
    assert wait_job(client)["saved"] == 1
    updated = documents()
    assert (
        updated["documents"] == [content] and updated["metadatas"][0]["modified"] == "2"
    )
    assert index.search("Beta website category management")[0]["text"] == content
    start()
    assert wait_job(client)["pending"] == 0
    feed = XML.replace("123", "789")
    content = "Gamma newsletter delivery settings"
    start()
    result = wait_job(client)
    assert result["deleted"] == 1 and result["saved"] == 1
    assert documents()["ids"] == []
    assert all(
        h["article"] != "123"
        for h in index.search("Beta website category management", threshold=-1)
    )
    assert client.get("articles/123").status_code == 404
    assert client.get("articles/789").json()["text"] == content
    reply = client.post("chat", json={"question": content}).json()
    assert reply["reason"] == "model_unconfigured" and reply["citations"] == []
    assert (
        client.get("feedback", headers=ADMIN).json()[0]["escalation_id"]
        == reply["escalation_id"]
    )


def test_video_metadata_only():
    import pytest

    from app.scraping.source import extract, sitemap

    article = sitemap(XML.encode())["123"]
    page = HTML.replace(
        "Body",
        '<iframe src="https://www.youtube.com/embed/kEmMr7JK3Bg?autoplay=1"></iframe>',
    )
    assert (
        extract(article, page.encode()).text
        == "Video only: Title\nhttps://www.youtube.com/embed/kEmMr7JK3Bg"
    )
    with pytest.raises(ValueError):
        extract(article, page.replace("www.youtube.com", "example.org").encode())

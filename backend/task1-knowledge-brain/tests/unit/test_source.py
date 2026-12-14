import asyncio

import httpx

from app.ingestion.state import State
from app.scraping.source import HOST, SITEMAP, Source

URL = f"https://{HOST}/support/solutions/articles/123-example"
XML = (
    f"<urlset xmlns='urn:test'><url><loc>{URL}</loc><lastmod>1</lastmod></url></urlset>"
)
HTML = "<div class='breadcrumb'><a>Home</a><a>Email</a><a>Title</a></div><article class='article-body'><h1>Title</h1>Body<img src='/pic'><img src='/pic'></article>"


def test_resume(tmp_path):
    calls = []

    def handle(r):
        calls.append(str(r.url))
        if len(calls) == 2:
            return httpx.Response(503)
        return httpx.Response(
            200, content={SITEMAP: XML, URL: HTML}.get(str(r.url), b"GIF89a")
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as c:
            s = Source(c, tmp_path, 0)
            db = State(tmp_path)
            assert (await db.crawl(s))["saved"] == 1
            db.db.close()
            db = State(tmp_path)
            assert (await db.crawl(s))["pending"] == 0
            a = db.read("123")
            assert a.category == "Email" and a.text == "Body"
            assert len(a.images) == 1 and (tmp_path / a.images[0]["file"]).exists()
            assert calls.count(URL) == 2
            db.db.close()

    asyncio.run(run())

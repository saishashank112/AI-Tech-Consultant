import asyncio
import hashlib
import re
import time
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from xml.etree import ElementTree as ET

import httpx
from bs4 import BeautifulSoup
from pydantic import BaseModel

HOST = "support.brilliantdirectories.com"
SITEMAP = f"https://{HOST}/support/sitemap.xml"


class Entry(BaseModel):
    id: str
    url: str
    modified: str = ""


class Article(Entry):
    title: str
    category: str
    text: str
    images: list[dict[str, str]] = []


def sitemap(xml: bytes) -> dict[str, Entry]:
    root = ET.fromstring(xml)
    entries = {}
    if root.tag.split("}")[-1] != "urlset":
        raise ValueError("Expected urlset")
    for row in root.findall("{*}url"):
        url = row.findtext("{*}loc", "").strip()
        match = re.fullmatch(
            r"https://support\.brilliantdirectories\.com/support/solutions/articles/(\d+)(?:-[^/?#]*)?/?",
            url,
        )
        if match:
            key = match[1]
            entries[key] = Entry(
                id=key, url=url, modified=row.findtext("{*}lastmod", "")
            )
    if not entries:
        raise ValueError("No articles")
    return entries


def allowed(url: str) -> bool:
    u = urlsplit(url)
    return u.scheme == "https" and (
        u.netloc in {HOST, "cdn.freshdesk.com", "www.brilliantdirectories.com"}
        or (u.netloc == "s3.amazonaws.com" and u.path.startswith("/cdn.freshdesk.com/"))
    )


def extract(entry: Entry, html: bytes) -> Article:
    soup = BeautifulSoup(html.decode("utf-8", "replace"), "html.parser")
    body = soup.select_one("article.article-body, [itemprop=articleBody]")
    if not body or not body.h1:
        raise ValueError("Missing article")
    title = body.h1.extract().get_text(" ", strip=True)
    crumbs = [a.get_text(" ", strip=True) for a in soup.select(".breadcrumb a")]
    for tag in body.select(
        "script,style,nav,footer,.the-article-link,.article-footer-content,.article-vote"
    ):
        tag.decompose()
    images = {}
    for tag in body.select("img"):
        url = urljoin(entry.url, tag.get("data-src") or tag.get("src") or "")
        if allowed(url) and url != entry.url:
            images[url] = {"url": url, "alt": tag.get("alt", ""), "file": ""}
    text = "\n".join(body.stripped_strings)
    # Some training pages contain a video and no written instructions.
    if not text:
        for frame in body.select("iframe[src]"):
            video = urlsplit(urljoin(entry.url, frame["src"]))
            if (
                video.scheme == "https"
                and video.netloc in {"www.youtube.com", "www.youtube-nocookie.com"}
                and re.fullmatch(r"/embed/[A-Za-z0-9_-]{11}", video.path)
            ):
                text = f"Video only: {title}\nhttps://{video.netloc}{video.path}"
                break
    if not title or not text:
        raise ValueError("Empty article")
    return Article(
        **entry.model_dump(),
        title=title,
        text=text,
        category=" / ".join(crumbs[1:-1]),
        images=list(images.values()),
    )


def media(data: bytes) -> str:
    for sig, mime in [
        (b"\x89PNG\r\n\x1a\n", "image/png"),
        (b"\xff\xd8\xff", "image/jpeg"),
        (b"GIF8", "image/gif"),
        (b"RIFF", "image/webp"),
    ]:
        if data.startswith(sig) and (sig != b"RIFF" or data[8:12] == b"WEBP"):
            return mime
    raise ValueError("Unsupported image")


class Source:
    def __init__(
        self,
        client: httpx.AsyncClient,
        images: Path,
        interval: float = 0.6,
        limit: int = 5,
    ):
        self.client, self.images, self.interval, self.limit = (
            client,
            images,
            interval,
            limit,
        )
        self.lock = asyncio.Lock()
        self.next = 0.0

    async def get(self, url: str) -> bytes:
        for attempt in range(3):
            delay = 2**attempt
            try:
                for _ in range(4):
                    if not allowed(url):
                        raise ValueError("Untrusted origin")
                    async with self.lock:
                        await asyncio.sleep(max(0, self.next - time.monotonic()))
                        self.next = time.monotonic() + self.interval
                    async with self.client.stream(
                        "GET", url, follow_redirects=False
                    ) as r:
                        if r.is_redirect:
                            url = urljoin(url, r.headers["location"])
                            continue
                        if r.headers.get("retry-after", "").isdigit():
                            delay = max(delay, int(r.headers["retry-after"]))
                        r.raise_for_status()
                        out = bytearray()
                        async for chunk in r.aiter_bytes():
                            out.extend(chunk)
                            if len(out) > 8_000_000:
                                raise ValueError("Oversized response")
                        return bytes(out)
                raise ValueError("Redirect limit")
            except httpx.HTTPError as exc:
                if attempt == 2 or (
                    isinstance(exc, httpx.HTTPStatusError)
                    and exc.response.status_code < 500
                    and exc.response.status_code not in (408, 429)
                ):
                    raise
                await asyncio.sleep(delay)
        raise RuntimeError()

    async def article(self, entry: Entry) -> Article:
        article = extract(entry, await self.get(entry.url))
        for image in article.images[: self.limit]:
            try:
                data = await self.get(image["url"])
                mime = media(data)
                name = hashlib.sha256(data).hexdigest() + "." + mime.split("/")[1]
                path = self.images / name
                if not path.exists():
                    tmp = path.with_suffix(".part")
                    tmp.write_bytes(data)
                    tmp.replace(path)
                image["file"] = name
            except (ValueError, httpx.HTTPError):
                image["file"] = ""
        return article

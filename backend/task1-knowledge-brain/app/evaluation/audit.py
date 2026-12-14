"""Read-only consistency and retrieval measurements for the recorded crawl."""

import hashlib
import json
import math
import statistics
import time
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

from app.config.settings import Config
from app.preprocessing.chunks import chunks
from app.scraping.source import sitemap
from app.vector_store.index import Index, State

HERE = Path(__file__).parent


def summary(times: list[float]) -> dict:
    if not times:
        return {}
    return {
        "median_ms": round(statistics.median(times), 1),
        "p95_ms": round(sorted(times)[math.ceil(0.95 * len(times)) - 1], 1),
    }


def audit() -> None:
    cfg = Config()
    xml = (cfg.data / "raw" / "validation.xml").read_bytes()
    entries = sitemap(xml)
    urls = [
        row.findtext("{*}loc", "").strip()
        for row in ET.fromstring(xml).findall("{*}url")
    ]
    articles = [u for u in urls if "/support/solutions/articles/" in u]
    state = State(cfg.data / "processed")
    idx = Index(state, cfg.size, cfg.overlap)
    bodies = defaultdict(list)
    image_links = set()
    local_images = set()
    mismatches = []
    missing = []
    videos = []
    expected = {}
    count = idx.col.count()
    for k, entry in entries.items():
        a = state.read(k)
        if a is None:
            missing.append(k)
            continue
        if (a.url, a.modified) != (entry.url, entry.modified):
            mismatches.append(k)
        if a.text.startswith("Video only: "):
            videos.append(k)
        normalized = " ".join(a.text.split()).casefold()
        bodies[hashlib.sha256(normalized.encode()).hexdigest()].append(k)
        for item in a.images:
            image_links.add(item["url"])
            if item["file"] and (cfg.data / "images" / item["file"]).is_file():
                local_images.add(item["file"])
        for pos, doc in enumerate(chunks(a.text, cfg.size, cfg.overlap)):
            expected[f"{k}:{pos}"] = (
                doc,
                k,
                a.url,
                a.title,
                a.category,
                a.modified,
                pos,
            )
    stale = []
    extras = []
    expected_count = len(expected)
    for offset in range(0, count, 500):
        page = idx.col.get(limit=500, offset=offset, include=["documents", "metadatas"])
        for uid, doc, meta in zip(
            page["ids"], page["documents"], page["metadatas"], strict=True
        ):
            value = expected.pop(uid, None)
            if value is None:
                extras.append(uid)
            elif value != (
                doc,
                meta["article"],
                meta["url"],
                meta["title"],
                meta["category"],
                meta["modified"],
                meta["position"],
            ):
                stale.append(uid)
    result = {
        "sitemap_sha256": hashlib.sha256(xml).hexdigest(),
        "sitemap_rows": len(urls),
        "article_rows": len(articles),
        "duplicate_article_urls": len(articles) - len(set(articles)),
        "unique_article_ids": len(entries),
        "missing_article_ids": missing,
        "metadata_mismatch": mismatches,
        "indexed_records": state.db.execute(
            "SELECT count(*) FROM articles WHERE indexed=?", (idx.version,)
        ).fetchone()[0],
        "pending_removals": state.db.execute("SELECT count(*) FROM removed").fetchone()[
            0
        ],
        "video_metadata_only": videos,
        "duplicate_body_groups": [v for v in bodies.values() if len(v) > 1],
        "unique_image_urls": len(image_links),
        "stored_images": len(local_images),
        "expected_chunks": expected_count,
        "actual_chunks": count,
        "missing_chunks": list(expected),
        "unexpected_chunks": extras,
        "stale_chunks": stale,
    }
    cases = json.loads((HERE / "questions.json").read_text())
    times = []
    rows = []
    idx.search("Email accounts")
    for key, question in cases.items():
        start = time.perf_counter()
        hits = idx.search(question)
        elapsed = round((time.perf_counter() - start) * 1000, 1)
        times.append(elapsed)
        ids = [h["article"] for h in hits]
        rows.append(
            {
                "question": question,
                "expected": key,
                "actual": ids,
                "rank": ids.index(key) + 1 if key in ids else None,
                "retrieval_ms": elapsed,
            }
        )
    result.update(
        articles=len(entries) - len(missing),
        chunks=count,
        screenshots=len(local_images),
        top1=sum(x["rank"] == 1 for x in rows),
        top5=sum(bool(x["rank"]) for x in rows),
        cases=len(rows),
        retrieval_latency=summary(times),
        results=rows,
    )
    (HERE / "results.json").write_text(json.dumps(result, indent=2) + "\n")
    print({k: v if not isinstance(v, list) else len(v) for k, v in result.items()})
    state.db.close()


if __name__ == "__main__":
    audit()

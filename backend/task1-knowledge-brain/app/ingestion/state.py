import asyncio
import json
import logging
import sqlite3
from pathlib import Path

from app.scraping.source import SITEMAP, Article, Source, sitemap


class State:
    def __init__(self, path: Path):
        self.path = path
        path.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path / "state.sqlite", check_same_thread=False)
        self.db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS articles(id TEXT PRIMARY KEY, body TEXT, indexed TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS runs(slot INTEGER PRIMARY KEY, status TEXT);
        CREATE TABLE IF NOT EXISTS removed(id TEXT PRIMARY KEY);
        """)

    def read(self, key: str) -> Article | None:
        row = self.db.execute("SELECT body FROM articles WHERE id=?", (key,)).fetchone()
        return Article.model_validate_json(row[0]) if row else None

    def save(self, article: Article) -> None:
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO articles(id,body) VALUES(?,?)",
                (article.id, article.model_dump_json()),
            )

    async def crawl(
        self, source: Source, batch: int = 4, limit: int | None = None, checkpoint=None
    ) -> dict:
        entries = sitemap(await source.get(SITEMAP))
        old = {
            row[0]
            for row in self.db.execute(
                "SELECT id FROM articles WHERE id NOT LIKE 'expert-%'"
            )
        }
        gone = old - entries.keys()
        if len(old) >= 20 and len(gone) > len(old) / 2:
            raise ValueError("Suspicious sitemap shrinkage")
        with self.db:
            for key in gone:
                self.db.execute("INSERT OR IGNORE INTO removed VALUES(?)", (key,))
                self.db.execute("DELETE FROM articles WHERE id=?", (key,))
        if checkpoint:
            await checkpoint()
        pending, repair = [], []
        for key, e in entries.items():
            a = self.read(key)
            if not a or not e.modified or (e.url, e.modified) != (a.url, a.modified):
                pending.append(e)
            elif any(
                not i["file"] or not (source.images / i["file"]).exists()
                for i in a.images[: source.limit]
            ):
                repair.append(e)
        pending.extend(repair)
        stats = {
            "total": len(entries),
            "deleted": len(gone),
            "pending": len(pending),
            "saved": 0,
            "failed": 0,
            "missing_images": 0,
        }

        async def fetch(entry):
            try:
                a = await source.article(entry)
                stats["missing_images"] += sum(
                    not i["file"] for i in a.images[: source.limit]
                )
                if self.read(a.id) != a:
                    self.save(a)
                    stats["saved"] += 1
            except Exception as exc:  # noqa: BLE001 - isolate job failures and omit sensitive exception details
                stats["failed"] += 1
                logging.getLogger(__name__).warning(
                    json.dumps(
                        {
                            "event": "article_failed",
                            "id": entry.id,
                            "error": type(exc).__name__,
                        }
                    )
                )

        pending = pending[:limit]
        for start in range(0, len(pending), batch):
            await asyncio.gather(*(fetch(e) for e in pending[start : start + batch]))
            if checkpoint:
                await checkpoint()
        return stats

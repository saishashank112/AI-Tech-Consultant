import asyncio
import json
import logging

import httpx

from app.chatbot.gemini import Gemini
from app.chatbot.rag import Claude, abstain, respond
from app.config.settings import Config
from app.feedback.review import Review
from app.ingestion.state import State
from app.scraping.source import Source
from app.vector_store.index import Index


class Brain:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.images = cfg.data / "images"
        self.images.mkdir(exist_ok=True, parents=True)
        self.state = State(cfg.data / "processed")
        self.review = Review(self.state)
        self.index = Index(State(self.state.path), cfg.size, cfg.overlap)
        self.model = (
            Claude(cfg.key.get_secret_value(), cfg.model)
            if cfg.key.get_secret_value()
            else None
        )
        if self.model is None and cfg.gemini_key.get_secret_value():
            self.model = Gemini(cfg.gemini_key.get_secret_value(), cfg.gemini_model)
        self.lock = asyncio.Lock()
        self.job: asyncio.Task | None = None
        last = self.state.db.execute("SELECT status FROM runs WHERE slot=1").fetchone()
        self.status = json.loads(last[0]) if last else {"phase": "idle"}

    def record(self, **status) -> None:
        self.status = status
        with self.state.db:
            self.state.db.execute(
                "INSERT OR REPLACE INTO runs VALUES(1,?)", (json.dumps(status),)
            )
        logging.getLogger("uvicorn.error").info(
            json.dumps(dict(event="ingest", **status))
        )

    async def sync(self) -> None:
        async with self.lock:
            work = asyncio.create_task(asyncio.to_thread(self.index.sync))
            try:
                await asyncio.shield(work)
            except asyncio.CancelledError:
                await work
                raise

    async def ingest(self, limit: int | None) -> None:
        try:
            async with httpx.AsyncClient(
                timeout=30, headers={"User-Agent": "KnowledgeBrain/1.0"}
            ) as client:
                source = Source(client, self.images, self.cfg.interval, self.cfg.images)
                stats = await self.state.crawl(
                    source, limit=limit, checkpoint=self.sync
                )
            self.record(phase="finished", **stats)
        except Exception as exc:  # noqa: BLE001 - isolate job failures and omit sensitive exception details
            self.record(phase="failed", error=type(exc).__name__)

    def start(self, limit: int | None = None) -> bool:
        if self.job and not self.job.done():
            return False
        self.record(phase="running", limit=limit)
        self.job = asyncio.create_task(self.ingest(limit))
        return True

    async def chat(self, question: str, image: bytes | None) -> dict:
        used = {}

        async def retrieve(query: str):
            async with self.lock:
                hits = await asyncio.to_thread(self.index.search, query)
                for h in hits:
                    used[h["article"]] = self.state.read(h["article"])
                if hits and (
                    image
                    or any(
                        w in question.lower()
                        for w in ("screen", "image", "button", "icon")
                    )
                ):
                    for item in used[hits[0]["article"]].images:
                        path = self.images / item["file"]
                        if (
                            item["file"]
                            and path.is_file()
                            and path.stat().st_size <= 3500000
                        ):
                            return hits, await asyncio.to_thread(path.read_bytes)
                return hits, None

        result = await respond(question, image, self.model, retrieve)
        if any(
            self.state.read(c["article"]) != used[c["article"]]
            for c in result["citations"]
        ):
            result = abstain("source_changed")
        result["escalation_id"] = (
            self.review.open(question, result["reason"]) if result["reason"] else None
        )
        return result

    async def close(self) -> None:
        if self.job and not self.job.done():
            self.job.cancel()
            await asyncio.gather(self.job, return_exceptions=True)
        if self.model:
            if isinstance(self.model, Gemini):
                await self.model.client.aclose()
            else:
                await self.model.client.close()
        self.state.db.close()
        self.index.state.db.close()

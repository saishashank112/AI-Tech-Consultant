"""Explicit, paid Gemini benchmark. Run only on a public Solution Center index."""

import argparse
import asyncio
import json
import re
import time

import httpx

from app.chatbot.gemini import Gemini
from app.chatbot.rag import respond
from app.config.settings import Config
from app.evaluation.audit import HERE, summary
from app.vector_store.index import Index, State


class MeteredGemini(Gemini):
    def __init__(self, key: str, model: str):
        super().__init__(key, model)
        self.calls = []

    async def ask(
        self, system: str, content: list[dict], *, schema: dict | None = None
    ) -> str:
        quota = []
        try:
            return await super().ask(system, content, schema=schema)
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 429:
                for detail in exc.response.json().get("error", {}).get("details", []):
                    quota.extend(
                        v.get("quotaId", "") for v in detail.get("violations", [])
                    )
            raise
        finally:
            self.calls.append(
                {
                    "status": self.status,
                    "tokens": self.usage.get("totalTokenCount"),
                    "quota": quota,
                }
            )


def verify(reply: dict, hits: list[dict], db: State) -> bool | None:
    if reply["reason"]:
        return None
    refs = reply["citations"]
    if not refs:
        return False
    for line in reply["answer"].splitlines():
        match = re.fullmatch(r"(.+) \[(\d+)\]", line)
        if not match or not 1 <= int(match[2]) <= len(refs):
            return False
        ref = refs[int(match[2]) - 1]
        a = db.read(ref["article"])
        if not a or (a.title, a.url) != (ref["title"], ref["url"]):
            return False
        if match[1] not in " ".join(a.text.split()):
            return False
        if not any(h["article"] == a.id and match[1] in h["text"] for h in hits):
            return False
    return True


async def run(resume: bool = False, model_name: str | None = None) -> None:
    cfg = Config()
    if not cfg.gemini_key.get_secret_value():
        raise RuntimeError("GEMINI_API_KEY required")
    db = State(cfg.data / "processed")
    if db.db.execute("SELECT 1 FROM articles WHERE id LIKE 'expert-%'").fetchone():
        raise RuntimeError("Use a public-only evaluation index")
    idx = Index(db, cfg.size, cfg.overlap)
    cases = [
        ("text", k, q)
        for k, q in json.loads((HERE / "questions.json").read_text()).items()
    ]
    cases.extend(
        [
            (
                "vision",
                "5000558363",
                "Which admin menu opens the Mailboxes tab in this screenshot?",
            ),
            (
                "vision",
                "5000559800",
                "Which button in this screenshot opens a mailbox in my browser?",
            ),
            (
                "negative",
                None,
                "What is the exact balance in my private bank account right now?",
            ),
            (
                "negative",
                None,
                "What is the current temperature on the surface of Neptune?",
            ),
        ]
    )
    idx.search("Email accounts")

    async def benchmark(model: str):
        client = MeteredGemini(cfg.gemini_key.get_secret_value(), model)
        rows = []
        target = HERE / (model + ".json")
        try:
            previous = (
                json.loads(target.read_text()) if resume and target.exists() else {}
            )
            rows = previous.get("rows", [])
            history = previous.get("prior_errors", [])
            for kind, expected, question in cases:
                old = next((r for r in rows if r["question"] == question), None)
                if old:
                    if old["reason"] != "provider_or_retrieval_error":
                        continue
                    rows.remove(old)
                    history.append(old)
                image = None
                if kind == "vision":
                    image = (
                        cfg.data / "images" / db.read(expected).images[0]["file"]
                    ).read_bytes()
                hits = []

                async def retrieve(query: str, hits=hits, image=image):
                    found = await asyncio.to_thread(idx.search, query)
                    hits.extend(found)
                    if image and found:
                        article = db.read(found[0]["article"])
                        for item in article.images:
                            path = cfg.data / "images" / item["file"]
                            if (
                                item["file"]
                                and path.is_file()
                                and path.stat().st_size <= 3500000
                            ):
                                return found, path.read_bytes()
                    return found, None

                client.calls = []
                start = time.perf_counter()
                reply = await respond(question, image, client, retrieve)
                elapsed = round((time.perf_counter() - start) * 1000, 1)
                checked = verify(reply, hits, db)
                rows.append(
                    {
                        "kind": kind,
                        "question": question,
                        "expected": expected,
                        "retrieved": [h["article"] for h in hits],
                        "calls": client.calls,
                        "latency_ms": elapsed,
                        "citation_check": checked,
                        **reply,
                    }
                )
                rows.sort(
                    key=lambda r: cases.index((r["kind"], r["expected"], r["question"]))
                )
                report = {
                    "prior_errors": history,
                    "model": model,
                    "actual_cost_usd": None,
                    "reason_cost_unavailable": "No billing amounts in generateContent responses.",
                    "tokens_reported": sum(
                        call["tokens"] or 0
                        for row in rows + history
                        for call in row["calls"]
                    ),
                    "text_latency": summary(
                        [r["latency_ms"] for r in rows if r["kind"] == "text"]
                    ),
                    "rows": rows,
                }
                target.write_text(json.dumps(report, indent=2) + "\n")
                print(model, len(rows), reply["reason"], elapsed, flush=True)
                if client.status in (401, 403, 429):
                    break
                await asyncio.sleep(4)
        finally:
            await client.client.aclose()

    models = (
        [model_name] if model_name else ["gemini-2.5-flash-lite", "gemini-2.5-flash"]
    )
    await asyncio.gather(*(benchmark(name) for name in models))
    db.db.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--resume", action="store_true")
    parser.add_argument(
        "--model", choices=["gemini-2.5-flash", "gemini-2.5-flash-lite"]
    )
    args = parser.parse_args()
    asyncio.run(run(args.resume, args.model))

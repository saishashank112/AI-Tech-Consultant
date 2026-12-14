import json
from pathlib import Path

from app.config.settings import Config
from app.vector_store.index import Index, State


def evaluate() -> None:
    cfg = Config()
    db = State(cfg.data / "processed")
    index = Index(db, cfg.size, cfg.overlap)
    index.sync()
    cases = json.loads(Path(__file__).with_name("questions.json").read_text())
    rows = []
    for expected, question in cases.items():
        hits = index.search(question)
        ids = [h["article"] for h in hits]
        rows.append(
            {
                "question": question,
                "expected": expected,
                "actual": ids,
                "rank": ids.index(expected) + 1 if expected in ids else None,
            }
        )
    result = {
        "articles": db.db.execute("SELECT COUNT(*) FROM articles").fetchone()[0],
        "screenshots": sum(
            1
            for f in (cfg.data / "images").iterdir()
            if f.suffix in {".png", ".jpeg", ".gif", ".webp"}
        ),
        "chunks": index.col.count(),
        "top1": sum(r["rank"] == 1 for r in rows),
        "top5": sum(r["rank"] is not None for r in rows),
        "cases": len(rows),
        "results": rows,
    }
    print({k: v for k, v in result.items() if k != "results"})
    Path(__file__).with_name("results.json").write_text(
        json.dumps(result, indent=2) + "\n"
    )
    db.db.close()


if __name__ == "__main__":
    evaluate()

import chromadb
from chromadb.config import Settings

from app.embeddings.local import Encoder
from app.ingestion.state import State
from app.preprocessing.chunks import chunks
from app.retrieval.member_workflows import (
    MEMBER_PROCESS,
    VISIBILITY_EVIDENCE,
    WORKFLOWS,
    complete_member_process,
    member_workflows,
)


def interleave(groups: list[list[dict]]) -> list[dict]:
    return [
        group[i]
        for i in range(max(map(len, groups), default=0))
        for group in groups
        if i < len(group)
    ]


class Index:
    def __init__(self, state: State, size: int = 620, overlap: int = 90):
        self.state, self.size, self.overlap = state, size, overlap
        self.version = f"minilm-v1:{size}:{overlap}"
        chunks("", size, overlap)
        self.encode = Encoder()
        self.client = chromadb.PersistentClient(
            path=str(state.path / "chroma"),
            settings=Settings(anonymized_telemetry=False),
        )
        self.col = self.client.get_or_create_collection(
            "knowledge", embedding_function=None, metadata={"hnsw:space": "cosine"}
        )
        if not self.col.count():
            with state.db:
                state.db.execute("UPDATE articles SET indexed=''")

    def sync(self) -> int:
        db = self.state.db
        for (key,) in db.execute("SELECT id FROM removed").fetchall():
            self.col.delete(where={"article": key})
            with db:
                db.execute("DELETE FROM removed WHERE id=?", (key,))
        pending = db.execute(
            "SELECT id FROM articles WHERE indexed<>?", (self.version,)
        ).fetchall()
        for (key,) in pending:
            a = self.state.read(key)
            parts = chunks(a.text, self.size, self.overlap)
            self.col.delete(where={"article": key})
            for offset in range(0, len(parts), 32):
                block = parts[offset : offset + 32]
                self.col.upsert(
                    ids=[key + ":" + str(offset + i) for i in range(len(block))],
                    embeddings=self.encode([a.title[:100] + "\n" + p for p in block]),
                    documents=block,
                    metadatas=[
                        {
                            "article": key,
                            "title": a.title,
                            "category": a.category,
                            "url": a.url,
                            "modified": a.modified,
                            "position": offset + i,
                        }
                        for i in range(len(block))
                    ],
                )
            with db:
                db.execute(
                    "UPDATE articles SET indexed=? WHERE id=?", (self.version, key)
                )
        return len(pending)

    def search(self, question: str, k: int = 5, threshold: float = 0.32) -> list[dict]:
        if complete_member_process(question):
            hits = []
            for step in MEMBER_PROCESS:
                candidates = self._search(step.query, k, threshold, (step.article,))
                selected = next(
                    (hit for hit in candidates if step.excerpt.search(hit["text"])),
                    None,
                )
                if selected:
                    hits.append(dict(selected, intent=step.key))
            return hits
        topics = member_workflows(question)
        if topics:
            groups = []
            for topic in topics:
                workflow = WORKFLOWS[topic]
                per_article = [
                    self._search(workflow.query, k, threshold, (article,))
                    for article in workflow.articles
                ]
                if topic == "listing_visibility":
                    per_article = [
                        [
                            hit
                            for hit in matches
                            if VISIBILITY_EVIDENCE[article].search(hit["text"])
                        ]
                        for article, matches in zip(
                            workflow.articles, per_article, strict=True
                        )
                    ]
                parts = interleave(per_article)
                if not parts and topic != "listing_visibility":
                    return []
                if topic == "listing_visibility":
                    groups.insert(0, parts)
                else:
                    groups.append(parts)
            return interleave(groups)[:k] if k >= len(topics) else []
        return self._search(question, k, threshold)

    def _search(
        self, question: str, k: int, threshold: float, articles: tuple[str, ...] = ()
    ) -> list[dict]:
        where = {"article": {"$in": list(articles)}} if articles else None
        count = (
            len(self.col.get(where=where, include=[])["ids"])
            if articles
            else self.col.count()
        )
        if not count:
            return []
        r = self.col.query(
            query_embeddings=self.encode([question]),
            n_results=min(count, k * 5),
            where=where,
        )
        results, seen = [], set()
        for chunk_id, meta, text, dist in zip(
            r["ids"][0], r["metadatas"][0], r["documents"][0], r["distances"][0]
        ):
            key = meta["article"]
            if 1 - dist < threshold or text in seen:
                continue
            if not self.state.db.execute(
                "SELECT 1 FROM articles WHERE id=? AND indexed=?", (key, self.version)
            ).fetchone():
                continue
            article = self.state.read(key)
            if (
                article is None
                or chunk_id != f"{article.id}:{meta.get('position')}"
                or (meta.get("url"), meta.get("title")) != (article.url, article.title)
            ):
                continue
            results.append(
                dict(**meta, chunk_id=chunk_id, text=text, score=round(1 - dist, 4))
            )
            seen.add(text)
            if len(results) == k:
                break
        return results

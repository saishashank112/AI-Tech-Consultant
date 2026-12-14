from uuid import uuid4

from app.ingestion.state import Article, State


class Review:
    def __init__(self, state: State):
        self.state = state
        state.db.execute("""CREATE TABLE IF NOT EXISTS questions(
            id TEXT PRIMARY KEY, question TEXT, reason TEXT, response TEXT DEFAULT '',
            approved INTEGER DEFAULT 0, created TEXT DEFAULT CURRENT_TIMESTAMP)""")

    def open(self, question: str, reason: str) -> str:
        key = uuid4().hex
        with self.state.db:
            self.state.db.execute(
                "INSERT INTO questions(id,question,reason) VALUES(?,?,?)",
                (key, question, reason),
            )
        return key

    def answer(self, key: str, response: str, approve: bool) -> str | None:
        db = self.state.db
        with db:
            row = db.execute(
                "SELECT question FROM questions WHERE id=?", (key,)
            ).fetchone()
            if not row:
                raise KeyError(key)
            db.execute(
                "UPDATE questions SET response=?,approved=? WHERE id=?",
                (response, approve, key),
            )
            article = "expert-" + key
            if approve:
                a = Article(
                    id=article,
                    title="Approved expert correction: " + row[0][:160],
                    category="Expert review",
                    url="/api/v1/articles/" + article,
                    text=response,
                )
                db.execute(
                    "INSERT OR REPLACE INTO articles(id,body) VALUES(?,?)",
                    (article, a.model_dump_json()),
                )
                return article
            db.execute("DELETE FROM articles WHERE id=?", (article,))
            db.execute("INSERT OR IGNORE INTO removed VALUES(?)", (article,))
        return None

import json
import sqlite3
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from app.schemas.contracts import MeetingInput, Proposal, ScopeChangeReport
from app.scope_analysis.integrity import verify_release


class Conflict(RuntimeError):
    pass


class Missing(RuntimeError):
    pass


class Store:
    def __init__(self, path: Path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS meetings(
                    id TEXT PRIMARY KEY, input TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
                    analysis TEXT, created TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS versions(
                    meeting TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL,
                    payload TEXT NOT NULL, changes TEXT, parent INTEGER, created TEXT NOT NULL,
                    PRIMARY KEY(meeting,version), FOREIGN KEY(meeting) REFERENCES meetings(id)
                );
                CREATE TABLE IF NOT EXISTS followups(
                    id TEXT PRIMARY KEY, meeting TEXT NOT NULL, version INTEGER NOT NULL, input TEXT NOT NULL,
                    FOREIGN KEY(meeting,version) REFERENCES versions(meeting,version)
                );
                CREATE TABLE IF NOT EXISTS audit(
                    id INTEGER PRIMARY KEY, meeting TEXT NOT NULL, event TEXT NOT NULL, version INTEGER,
                    note TEXT NOT NULL, created TEXT NOT NULL, FOREIGN KEY(meeting) REFERENCES meetings(id)
                );
            """)

    @contextmanager
    def connection(self, write: bool = False) -> Iterator[sqlite3.Connection]:
        db = sqlite3.connect(self.path, timeout=5)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            with db:
                if write:
                    db.execute("BEGIN IMMEDIATE")
                yield db
        finally:
            db.close()

    @staticmethod
    def now() -> str:
        return datetime.now(UTC).isoformat()

    def log(
        self,
        db: sqlite3.Connection,
        key: str,
        event: str,
        version: int | None = None,
        note: str = "",
    ) -> None:
        db.execute(
            "INSERT INTO audit(meeting,event,version,note,created) VALUES(?,?,?,?,?)",
            (key, event, version, note, self.now()),
        )

    def create(self, item: MeetingInput) -> str:
        key = uuid.uuid4().hex
        with self.connection(True) as db:
            db.execute(
                "INSERT INTO meetings(id,input,created) VALUES(?,?,?)",
                (key, item.model_dump_json(), self.now()),
            )
            self.log(db, key, "meeting_created")
        return key

    def row(self, db: sqlite3.Connection, key: str) -> sqlite3.Row:
        row = db.execute("SELECT * FROM meetings WHERE id=?", (key,)).fetchone()
        if row is None:
            raise Missing()
        return row

    def latest(self, db: sqlite3.Connection, key: str) -> sqlite3.Row | None:
        return db.execute(
            "SELECT * FROM versions WHERE meeting=? ORDER BY version DESC LIMIT 1",
            (key,),
        ).fetchone()

    def snapshot(self, key: str) -> tuple[dict, sqlite3.Row | None]:
        with self.connection() as db:
            return dict(self.row(db, key)), self.latest(db, key)

    def inspect(self, key: str) -> dict:
        with self.connection() as db:
            row = self.row(db, key)
            versions = db.execute(
                "SELECT version,status,parent,created FROM versions WHERE meeting=? ORDER BY version",
                (key,),
            )
            return {
                "id": key,
                "meeting": json.loads(row["input"]),
                "revision": row["revision"],
                "analyzed": row["analysis"] is not None,
                "analysis": json.loads(row["analysis"])["analysis"]
                if row["analysis"]
                else None,
                "versions": [dict(v) for v in versions],
                "audit": [
                    dict(v)
                    for v in db.execute(
                        "SELECT event,version,note,created FROM audit WHERE meeting=? ORDER BY id",
                        (key,),
                    )
                ],
                "followups": [
                    {
                        "id": v["id"],
                        "version": v["version"],
                        "meeting": json.loads(v["input"]),
                    }
                    for v in db.execute(
                        "SELECT * FROM followups WHERE meeting=? ORDER BY version",
                        (key,),
                    )
                ],
            }

    def version(self, key: str, number: int) -> sqlite3.Row:
        with self.connection() as db:
            row = db.execute(
                "SELECT * FROM versions WHERE meeting=? AND version=?", (key, number)
            ).fetchone()
            if not row:
                raise Missing()
            return row

    def save_analysis(self, key: str, revision: int, proposal: Proposal) -> None:
        with self.connection(True) as db:
            row = self.row(db, key)
            if row["revision"] != revision or self.latest(db, key) is not None:
                raise Conflict()
            db.execute(
                "UPDATE meetings SET analysis=?, revision=revision+1 WHERE id=?",
                (proposal.model_dump_json(), key),
            )
            self.log(db, key, "analyzed")

    def draft(
        self,
        key: str,
        revision: int,
        proposal: Proposal,
        changes: ScopeChangeReport | None = None,
        followup: tuple[str, MeetingInput] | None = None,
        event: str = "drafted",
        note: str = "",
    ) -> int:
        with self.connection(True) as db:
            row = self.row(db, key)
            if row["revision"] != revision:
                raise Conflict()
            newest = self.latest(db, key)
            parent = newest["version"] if newest else None
            number = (parent or 0) + 1
            db.execute(
                "INSERT INTO versions VALUES(?,?,?,?,?,?,?)",
                (
                    key,
                    number,
                    "draft",
                    proposal.model_dump_json(),
                    changes.model_dump_json() if changes else None,
                    parent,
                    self.now(),
                ),
            )
            if followup:
                db.execute(
                    "INSERT INTO followups VALUES(?,?,?,?)",
                    (followup[0], key, number, followup[1].model_dump_json()),
                )
            db.execute("UPDATE meetings SET revision=revision+1 WHERE id=?", (key,))
            self.log(db, key, event, number, note)
            return number

    def review(self, key: str, version: int, status: str, note: str) -> None:
        with self.connection(True) as db:
            self.row(db, key)
            latest = self.latest(db, key)
            if (
                not latest
                or latest["version"] != version
                or latest["status"] != "draft"
            ):
                raise Conflict()
            if status == "approved":
                try:
                    verify_release(Proposal.model_validate_json(latest["payload"]))
                except ValueError as exc:
                    raise Conflict(str(exc)) from exc
            db.execute(
                "UPDATE versions SET status=? WHERE meeting=? AND version=?",
                (status, key, version),
            )
            db.execute("UPDATE meetings SET revision=revision+1 WHERE id=?", (key,))
            self.log(db, key, status, version, note)

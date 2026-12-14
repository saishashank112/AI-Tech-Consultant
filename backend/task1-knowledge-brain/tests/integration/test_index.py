import pytest

from app.ingestion.state import Article, State
from app.preprocessing.chunks import chunks
from app.vector_store.index import Index


def test_chunk():
    assert chunks("abcdefgh", 5, 2) == ["abcde", "defgh"]
    with pytest.raises(ValueError):
        chunks("a", 2, 2)


def test_vectors(tmp_path):
    db = State(tmp_path)
    a = Article(
        id="1",
        title="Email forwarding",
        text="Forward an email to your mailbox",
        category="Mail",
        url="https://example.org",
    )
    db.save(a)
    idx = Index(db)
    assert idx.sync() == 1 and idx.sync() == 0
    assert idx.search("How do I forward mail?")[0]["article"] == "1"
    a.text = "New inbox instructions"
    db.save(a)
    assert not idx.search("Email forwarding")
    idx.sync()
    assert Index(db).search("Email forwarding")[0]["text"] == a.text
    with db.db:
        db.db.execute("INSERT INTO removed VALUES('1')")
        db.db.execute("DELETE FROM articles")
    assert not idx.search("Email forwarding")
    idx.sync()
    assert idx.col.count() == 0
    db.db.close()

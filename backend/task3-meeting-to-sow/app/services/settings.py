import os
from pathlib import Path

from dotenv import load_dotenv
from pydantic import AnyHttpUrl, BaseModel, Field, SecretStr

SERVICE = Path(__file__).resolve().parents[2]


class Settings(BaseModel):
    gemini_key: SecretStr = SecretStr("")
    token: SecretStr = SecretStr("")
    model: str = Field(default="gemini-3.1-flash-lite", pattern=r"^gemini-[a-z0-9.-]+$")
    knowledge_url: AnyHttpUrl = AnyHttpUrl("http://127.0.0.1:8001")
    db: Path = SERVICE / "data/processed/sow.sqlite"
    chunk_chars: int = Field(default=8500, ge=800, le=30000)
    overlap_turns: int = Field(default=2, ge=0, le=10)
    knowledge_parallel: int = Field(default=2, ge=1, le=5)

    @classmethod
    def from_env(cls):
        load_dotenv(SERVICE.parents[1] / ".env")
        return cls(
            gemini_key=SecretStr(os.getenv("GEMINI_API_KEY", "")),
            token=SecretStr(os.getenv("SOW_API_TOKEN", "")),
            model=os.getenv("SOW_MODEL", "gemini-3.1-flash-lite"),
            knowledge_url=os.getenv("SOW_KB_URL", "http://127.0.0.1:8001"),
            db=os.getenv("SOW_DB", str(SERVICE / "data/processed/sow.sqlite")),
            chunk_chars=os.getenv("SOW_CHUNK_CHARS", "8500"),
            overlap_turns=os.getenv("SOW_OVERLAP_TURNS", "2"),
        )

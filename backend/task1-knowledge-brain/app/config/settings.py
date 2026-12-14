import os
from pathlib import Path

from dotenv import load_dotenv
from pydantic import BaseModel, Field, SecretStr

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT.parents[1] / ".env")


class Config(BaseModel):
    data: Path = ROOT / "data"
    key: SecretStr = SecretStr(os.getenv("ANTHROPIC_API_KEY", ""))
    gemini_key: SecretStr = SecretStr(os.getenv("GEMINI_API_KEY", ""))
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash-lite")
    admin: SecretStr = SecretStr(os.getenv("KB_ADMIN_TOKEN", ""))
    model: str = os.getenv("KB_MODEL", "claude-sonnet-4-6")
    size: int = Field(
        default=os.getenv("KB_CHUNK_SIZE", "620"), ge=32, le=2000, validate_default=True
    )
    overlap: int = Field(
        default=os.getenv("KB_OVERLAP", "90"), ge=0, validate_default=True
    )
    images: int = Field(
        default=os.getenv("KB_IMAGES", "5"), ge=0, le=30, validate_default=True
    )
    interval: float = Field(
        default=os.getenv("KB_INTERVAL", "0.6"), ge=0.1, validate_default=True
    )
    daily: bool = Field(default=os.getenv("KB_DAILY", "true"), validate_default=True)

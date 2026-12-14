from pydantic import BaseModel, ConfigDict, Field


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Chat(Input):
    question: str = Field(min_length=1, max_length=2000)
    image_base64: str | None = Field(default=None, min_length=4, max_length=4666668)


class Ingest(Input):
    limit: int | None = Field(default=None, ge=1, le=10000)


class Feedback(Input):
    escalation_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    response: str = Field(min_length=8, max_length=10000)
    approved: bool = Field(default=False, strict=True)

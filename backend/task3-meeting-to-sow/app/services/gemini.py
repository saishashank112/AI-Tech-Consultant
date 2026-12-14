import asyncio
import json
import re
from typing import Protocol, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

T = TypeVar("T", bound=BaseModel)


class AgentError(RuntimeError):
    def __init__(self, stage: str, status: int | None = None):
        super().__init__(stage)
        self.stage, self.status = stage, status


class Model(Protocol):
    async def generate(self, instruction: str, data: object, schema: type[T]) -> T: ...


def serving_schema(value):
    # Keep semantic constraints in Pydantic and use a smaller decoding grammar.
    if isinstance(value, list):
        return [serving_schema(item) for item in value]
    if not isinstance(value, dict):
        return value
    omitted = {
        "title",
        "default",
        "minLength",
        "maxLength",
        "minItems",
        "maxItems",
        "minimum",
        "maximum",
        "pattern",
    }
    return {
        key: (
            {name: serving_schema(item) for name, item in data.items()}
            if key in {"properties", "$defs"}
            else serving_schema(data)
        )
        for key, data in value.items()
        if key not in omitted
    }


class Gemini:
    def __init__(
        self, client: httpx.AsyncClient, key: str, model: str, *, measure: bool = False
    ):
        if not re.fullmatch(r"gemini-[a-z0-9.-]+", model):
            raise ValueError("Invalid Gemini model ID")
        self.client, self.key, self.model = client, key, model
        self.metrics: list[dict] | None = [] if measure else None

    async def generate(self, instruction: str, data: object, schema: type[T]) -> T:
        if not self.key:
            raise AgentError("gemini_unconfigured")

        for attempt in range(2):
            try:
                response = await self.client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent",
                    headers={"x-goog-api-key": self.key},
                    json={
                        "systemInstruction": {"parts": [{"text": instruction}]},
                        "contents": [
                            {
                                "role": "user",
                                "parts": [
                                    {"text": json.dumps(data, ensure_ascii=False)}
                                ],
                            }
                        ],
                        "generationConfig": {
                            "temperature": 0,
                            "maxOutputTokens": 12288,
                            "responseMimeType": "application/json",
                            "responseJsonSchema": serving_schema(
                                schema.model_json_schema()
                            ),
                            **(
                                {"thinkingConfig": {"thinkingBudget": 0}}
                                if re.fullmatch(
                                    r"gemini-2\.5-flash(?:-lite)?", self.model
                                )
                                else {}
                            ),
                        },
                    },
                )
            except httpx.TransportError:
                if self.metrics is not None:
                    self.metrics.append({"status": None, "tokens": None})
                if not attempt:
                    await asyncio.sleep(0.5)
                    continue
                raise AgentError("gemini_transport") from None
            if response.status_code >= 500 and not attempt:
                if self.metrics is not None:
                    self.metrics.append(
                        {"status": response.status_code, "tokens": None}
                    )
                await asyncio.sleep(0.75)
                continue
            if not response.is_success:
                if self.metrics is not None:
                    self.metrics.append(
                        {"status": response.status_code, "tokens": None}
                    )
                raise AgentError("gemini_http", response.status_code)
            try:
                payload = response.json()
                if self.metrics is not None:
                    self.metrics.append(
                        {
                            "status": response.status_code,
                            "tokens": payload.get("usageMetadata", {}).get(
                                "totalTokenCount"
                            ),
                        }
                    )
                parts = payload["candidates"][0]["content"]["parts"]
                return schema.model_validate_json(
                    "".join(
                        part.get("text", "")
                        for part in parts
                        if not part.get("thought")
                    )
                )
            except (KeyError, ValueError, TypeError, IndexError, ValidationError):
                raise AgentError("gemini_output", response.status_code) from None
        raise AgentError("gemini_transport")

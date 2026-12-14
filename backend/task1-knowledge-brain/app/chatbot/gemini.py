"""Gemini transport for the existing extractive RAG and screenshot prompts."""

import re

import httpx


class Gemini:
    def __init__(self, key: str, model: str):
        if not re.fullmatch(r"gemini-[a-z0-9.-]+", model):
            raise ValueError("Invalid Gemini model name")
        self.model = model
        self.client = httpx.AsyncClient(
            base_url="https://generativelanguage.googleapis.com/v1beta/",
            headers={"x-goog-api-key": key},
            timeout=45,
            follow_redirects=False,
        )
        self.usage: dict = {}
        self.status: int | None = None

    async def ask(
        self, system: str, content: list[dict], *, schema: dict | None = None
    ) -> str:
        parts = []
        for item in content:
            if item["type"] == "text":
                parts.append({"text": item["text"]})
            else:
                image = item["source"]
                parts.append(
                    {
                        "inlineData": {
                            "mimeType": image["media_type"],
                            "data": image["data"],
                        }
                    }
                )
        structured = any(item["type"] == "text" for item in content)
        options = {"temperature": 0, "maxOutputTokens": 2048 if structured else 512}
        if structured:
            options["responseMimeType"] = "application/json"
        if schema is not None:
            options["responseJsonSchema"] = schema
        self.usage = {}
        self.status = None
        response = await self.client.post(
            f"models/{self.model}:generateContent",
            json={
                "systemInstruction": {"parts": [{"text": system}]},
                "contents": [{"role": "user", "parts": parts}],
                "generationConfig": options,
            },
        )
        self.status = response.status_code
        response.raise_for_status()
        result = response.json()
        self.usage = result.get("usageMetadata", {})
        return "".join(
            p.get("text", "")
            for p in result["candidates"][0]["content"]["parts"]
            if not p.get("thought")
        )

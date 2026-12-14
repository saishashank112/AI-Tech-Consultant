import asyncio
import json
from datetime import UTC, datetime

import httpx2 as httpx
from anthropic import AsyncAnthropic

from app.chatbot.rag import Claude, respond
from app.scheduling.daily import schedule
from tests.unit.test_rag import HITS, RAW


def test_sdk_transport():
    async def run():
        def handler(req):
            assert req.url.path == "/v1/messages"
            assert json.loads(req.content)["model"] == "test-model"
            return httpx.Response(
                200,
                json={
                    "id": "test",
                    "type": "message",
                    "role": "assistant",
                    "content": [{"type": "text", "text": RAW}],
                    "model": "test-model",
                    "stop_reason": "end_turn",
                    "stop_sequence": None,
                    "usage": {"input_tokens": 1, "output_tokens": 1},
                },
            )

        model = Claude("test", "test-model")
        await model.client.close()
        model.client = AsyncAnthropic(
            api_key="test",
            http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
        )

        async def lookup(query):
            return HITS, None

        answer = await respond("where is inbox?", None, model, lookup)
        await model.client.close()
        assert answer["citations"][0]["article"] == "123"

    asyncio.run(run())


def test_scheduler():
    async def run():
        event = asyncio.Event()

        class Fake:
            def start(self):
                event.set()

        scheduler = schedule(Fake())
        job = scheduler.get_jobs()[0]
        assert job.next_run_time.hour == 2 and job.next_run_time.minute == 0
        job.modify(next_run_time=datetime.now(UTC))
        await asyncio.wait_for(event.wait(), timeout=4)
        scheduler.shutdown()

    asyncio.run(run())

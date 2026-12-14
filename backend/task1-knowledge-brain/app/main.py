import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.v1.routes import router
from app.config.settings import Config
from app.scheduling.daily import schedule
from app.services.brain import Brain


def create_app(config: Config | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(api: FastAPI):
        brain = Brain(config or Config())
        api.state.brain = brain
        scheduler = None
        try:
            await brain.sync()
            if brain.status["phase"] == "running":
                brain.start(brain.status.get("limit"))
            if brain.cfg.daily:
                scheduler = schedule(brain)
            yield
        finally:
            if scheduler:
                scheduler.shutdown(wait=False)
            await brain.close()

    api = FastAPI(title="Knowledge Brain", lifespan=lifespan)
    api.include_router(router)

    @api.exception_handler(RequestValidationError)
    async def invalid(request: Request, exc: RequestValidationError):
        return JSONResponse({"detail": "Invalid input"}, status_code=422)

    @api.exception_handler(Exception)
    async def error(request: Request, exc: Exception):
        logging.getLogger(__name__).error(
            json.dumps({"event": "request_failed", "error": type(exc).__name__})
        )
        return JSONResponse({"detail": "Request failed"}, status_code=500)

    return api


app = create_app()

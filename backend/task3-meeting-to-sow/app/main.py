import asyncio
import json
import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.agents.estimation_engineer.agent import EstimationEngineer
from app.agents.knowledge_consultant.agent import KnowledgeBrain, KnowledgeConsultant
from app.agents.proposal_writer.agent import ProposalWriter
from app.agents.requirement_analyst.agent import RequirementAnalyst
from app.api.routes import router
from app.change_detection.agent import ScopeChangeAnalyst
from app.human_review.store import Conflict, Missing, Store
from app.orchestration.workflow import Workflow
from app.services.gemini import AgentError, Gemini, Model
from app.services.settings import Settings

log = logging.getLogger(__name__)


def create_app(
    settings: Settings | None = None,
    model: Model | None = None,
    knowledge_transport: httpx.AsyncBaseTransport | None = None,
) -> FastAPI:
    @asynccontextmanager
    async def lifespan(api: FastAPI):
        cfg = settings or Settings.from_env()
        async with httpx.AsyncClient(
            timeout=55, follow_redirects=False, transport=knowledge_transport
        ) as client:
            provider = model or Gemini(
                client, cfg.gemini_key.get_secret_value(), cfg.model
            )
            api.state.settings = cfg
            api.state.store = Store(cfg.db)
            api.state.capacity = asyncio.Semaphore(2)
            api.state.workflow = Workflow(
                RequirementAnalyst(provider, cfg.chunk_chars, cfg.overlap_turns),
                KnowledgeConsultant(
                    provider,
                    KnowledgeBrain(client, str(cfg.knowledge_url)),
                    cfg.knowledge_parallel,
                ),
                EstimationEngineer(),
                ProposalWriter(),
                ScopeChangeAnalyst(provider),
            )
            yield

    api = FastAPI(title="Meeting to Scope of Work", lifespan=lifespan)
    api.include_router(router)

    async def invalid(request: Request, exc: RequestValidationError):
        return JSONResponse({"error": "invalid_input"}, status_code=422)

    async def conflict(request: Request, exc: Conflict):
        return JSONResponse(
            {"error": "invalid_state_or_stale_revision"}, status_code=409
        )

    async def missing(request: Request, exc: Missing):
        return JSONResponse({"error": "not_found"}, status_code=404)

    async def provider_failure(request: Request, exc: AgentError):
        log.warning(
            json.dumps(
                {"event": "agent_error", "stage": exc.stage, "status": exc.status}
            )
        )
        return JSONResponse(
            {"error": "agent_unavailable", "stage": exc.stage}, status_code=503
        )

    api.add_exception_handler(RequestValidationError, invalid)
    api.add_exception_handler(Conflict, conflict)
    api.add_exception_handler(Missing, missing)
    api.add_exception_handler(AgentError, provider_failure)
    return api


app = create_app()

import base64
import secrets

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from app.multimodal.vision import image_block
from app.schemas.requests import Chat, Feedback, Ingest
from app.services.brain import Brain

router = APIRouter(prefix="/api/v1")


def service(request: Request) -> Brain:
    return request.app.state.brain


def admin(request: Request, x_admin_token: str = Header(default="")) -> None:
    token = service(request).cfg.admin.get_secret_value()
    if not token or not secrets.compare_digest(token.encode(), x_admin_token.encode()):
        raise HTTPException(403, "Admin access required")


@router.get("/health")
async def health(request: Request) -> dict:
    b = service(request)
    count, ready = b.state.db.execute(
        "SELECT count(*),count(nullif(indexed,'')) FROM articles"
    ).fetchone()
    return {
        "status": "ok",
        "articles": count,
        "indexed": ready,
        "claude_configured": bool(b.cfg.key.get_secret_value()),
        "gemini_configured": bool(b.cfg.gemini_key.get_secret_value()),
        "model": b.model.model if b.model else None,
        "daily": b.cfg.daily,
        "ingest": b.status,
    }


@router.post("/ingest", dependencies=[Depends(admin)], status_code=202)
async def ingest(request: Request, body: Ingest | None = None) -> dict:
    if not service(request).start(body.limit if body else None):
        raise HTTPException(409, "Ingestion running")
    return {"phase": "running"}


@router.get("/articles/{article_id}")
async def get_article(article_id: str, request: Request) -> dict:
    article = service(request).state.read(article_id)
    if not article:
        raise HTTPException(404, "Unknown article")
    return article.model_dump()


@router.post("/chat")
async def chat(body: Chat, request: Request) -> dict:
    data = None
    if body.image_base64:
        try:
            data = base64.b64decode(body.image_base64, validate=True)
            image_block(data)
        except ValueError:
            raise HTTPException(422, "Invalid or oversized screenshot")
    return await service(request).chat(body.question, data)


@router.get("/feedback", dependencies=[Depends(admin)])
async def queue(request: Request, offset: int = 0) -> list[dict]:
    rows = service(request).state.db.execute(
        "SELECT id,question,reason,response FROM questions WHERE approved=0 ORDER BY rowid LIMIT 100 OFFSET ?",
        (offset,),
    )
    return [
        {"escalation_id": k, "question": q, "reason": r, "response": a}
        for k, q, r, a in rows
    ]


@router.post("/feedback", dependencies=[Depends(admin)])
async def feedback(body: Feedback, request: Request) -> dict:
    b = service(request)
    async with b.lock:
        try:
            key = b.review.answer(body.escalation_id, body.response, body.approved)
        except KeyError:
            raise HTTPException(404, "Unknown escalation")
    await b.sync()
    return {"approved": body.approved, "article_id": key}

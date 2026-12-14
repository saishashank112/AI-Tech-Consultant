import secrets
import sqlite3
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from app.human_review.store import Conflict
from app.proposal_generation.markdown import render
from app.schemas.contracts import (
    FollowUpInput,
    MeetingInput,
    Proposal,
    ProposalEdit,
    ReviewVersion,
    ScopeChangeReport,
)
from app.scope_analysis.integrity import validate_explicit_exclusions, verify_release


def authorized(request: Request, authorization: str = Header(default="")) -> None:
    token = request.app.state.settings.token.get_secret_value()
    if not token or not secrets.compare_digest(
        ("Bearer " + token).encode(), authorization.encode()
    ):
        raise HTTPException(401, "Operator authorization required")


router = APIRouter(prefix="/api/v1/meetings", dependencies=[Depends(authorized)])


def documents(row: sqlite3.Row) -> tuple[Proposal, ScopeChangeReport | None]:
    proposal = Proposal.model_validate_json(row["payload"])
    report = (
        ScopeChangeReport.model_validate_json(row["changes"])
        if row["changes"]
        else None
    )
    return proposal, report


def proposal_response(row: sqlite3.Row) -> dict:
    proposal, report = documents(row)
    issue = integrity_issue(proposal)
    markdown = render(proposal, report)
    if issue:
        markdown = {
            name: "> Scope integrity warning. Internal historical copy only.\n\n" + text
            for name, text in markdown.items()
        }
    if row["status"] != "approved":
        markdown = {
            name: "> Internal review copy - " + row["status"] + "\n\n" + doc
            for name, doc in markdown.items()
        }
    return {
        "version": row["version"],
        "status": row["status"],
        "integrity_issue": issue,
        "content": proposal.model_dump(mode="json"),
        "scope_changes": report.model_dump(mode="json") if report else None,
        "markdown": markdown,
    }


@router.post("", status_code=201)
async def create(item: MeetingInput, request: Request):
    key = request.app.state.store.create(item)
    return {"id": key}


@router.get("/{key}")
async def meeting(key: str, request: Request):
    return request.app.state.store.inspect(key)


@router.post("/{key}/analyze")
async def analyze(key: str, request: Request):
    app = request.app.state
    row, latest = app.store.snapshot(key)
    if latest:
        raise Conflict()
    async with app.capacity:
        result = await app.workflow.analyze(
            MeetingInput.model_validate_json(row["input"]), key
        )
    app.store.save_analysis(key, row["revision"], result)
    return result


@router.post("/{key}/proposal", status_code=201)
async def propose(key: str, request: Request, regenerate: bool = False):
    app = request.app.state
    row, latest = app.store.snapshot(key)
    if (
        not row["analysis"]
        or (latest and not regenerate)
        or (
            latest
            and latest["status"] == "approved"
            and not integrity_issue(documents(latest)[0])
        )
    ):
        raise Conflict()
    report = None
    result = Proposal.model_validate_json(row["analysis"])
    if latest:
        previous, report = documents(latest)
        # Rebuild from the latest structured scope and discard presentation edits only.
        result = app.workflow.writer.write(
            previous.proposal.title,
            previous.analysis,
            previous.knowledge,
            previous.estimates,
        )
    version = app.store.draft(
        key,
        row["revision"],
        result,
        report,
        event="regenerated" if latest else "drafted",
    )
    return proposal_response(app.store.version(key, version))


@router.get("/{key}/proposal/{version}")
async def draft_version(key: str, version: int, request: Request):
    return proposal_response(request.app.state.store.version(key, version))


@router.patch("/{key}/proposal", status_code=201)
async def edit(key: str, item: ProposalEdit, request: Request):
    store = request.app.state.store
    row, latest = store.snapshot(key)
    if not latest or latest["status"] != "draft" or latest["version"] != item.version:
        raise Conflict()
    proposal, report = documents(latest)
    proposal.proposal.summary = item.summary
    proposal.proposal.scope.assumptions = item.assumptions
    # Preserve evidence-derived exclusions even if an operator requests additional exclusions.
    proposal.proposal.scope.exclusions = list(
        dict.fromkeys(proposal.proposal.scope.exclusions + item.exclusions)
    )
    try:
        validate_explicit_exclusions(proposal)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    version = store.draft(
        key, row["revision"], proposal, report, event="edited", note=item.note
    )
    return proposal_response(store.version(key, version))


@router.post("/{key}/follow-up", status_code=201)
async def follow_up(key: str, item: FollowUpInput, request: Request):
    app = request.app.state
    row, latest = app.store.snapshot(key)
    if (
        not latest
        or latest["status"] != "approved"
        or latest["version"] != item.baseline_version
    ):
        raise Conflict()
    base, _ = documents(latest)
    release_integrity(base)
    ref = uuid.uuid4().hex
    async with app.capacity:
        revised, report = await app.workflow.followup(base, item, ref)
    version = app.store.draft(
        key, row["revision"], revised, report, (ref, item), "followup_drafted"
    )
    return proposal_response(app.store.version(key, version))


@router.get("/{key}/scope-changes")
async def scope_changes(key: str, request: Request):
    _, latest = request.app.state.store.snapshot(key)
    if not latest or not latest["changes"]:
        raise HTTPException(404, "No scope change report")
    return proposal_response(latest)["scope_changes"]


@router.post("/{key}/approve")
async def approve(key: str, item: ReviewVersion, request: Request):
    request.app.state.store.review(key, item.version, "approved", item.note)
    return {"version": item.version, "status": "approved"}


@router.post("/{key}/reject")
async def reject(key: str, item: ReviewVersion, request: Request):
    request.app.state.store.review(key, item.version, "rejected", item.note)
    return {"version": item.version, "status": "rejected"}


@router.get("/{key}/client-proposal")
async def release(key: str, request: Request):
    _, latest = request.app.state.store.snapshot(key)
    if not latest or latest["status"] != "approved":
        raise Conflict()
    proposal, report = documents(latest)
    release_integrity(proposal)
    return {
        "version": latest["version"],
        "proposal": proposal.proposal,
        "markdown": render(proposal, report)["proposal"],
    }


def integrity_issue(proposal: Proposal) -> str | None:
    try:
        verify_release(proposal)
    except ValueError as exc:
        return str(exc)
    return None


def release_integrity(proposal: Proposal) -> None:
    if issue := integrity_issue(proposal):
        raise HTTPException(409, issue)

"""Live Gemini and Knowledge Brain evaluation on the public simulated meetings."""

import argparse
import asyncio
import json
import os
import re
import time
from pathlib import Path

import httpx

from app.agents.estimation_engineer.agent import EstimationEngineer
from app.agents.knowledge_consultant.agent import KnowledgeBrain, KnowledgeConsultant
from app.agents.proposal_writer.agent import ProposalWriter
from app.agents.requirement_analyst.agent import RequirementAnalyst
from app.change_detection.agent import ScopeChangeAnalyst
from app.orchestration.workflow import Workflow
from app.proposal_generation.markdown import render
from app.schemas.contracts import (
    FollowUpInput,
    MeetingInput,
    Proposal,
    ScopeChangeReport,
)
from app.services.gemini import AgentError, Gemini
from app.services.settings import SERVICE, Settings

HERE = Path(__file__).resolve().parent
CASES = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))


def assess(case: dict, result: Proposal, change: ScopeChangeReport | None) -> bool:
    kind, pattern = case["check"], case["pattern"]

    def matches(values):
        return any(re.search(pattern, value, re.IGNORECASE) for value in values)

    requirements = result.analysis.all_requirements()
    if change is not None:
        if kind == "delta":
            return change.additional.low == sum(
                v.additional.low for v in change.changes
            ) and change.additional.high == sum(
                v.additional.high for v in change.changes
            )
        return matches(
            item.description for item in change.changes if item.action == kind
        )
    if kind == "estimate":
        tasks = result.estimates.tasks
        ids = {task.id for task in tasks}
        return (
            bool(tasks)
            and result.estimates.total.high == sum(t.hours.high for t in tasks)
            and all(
                t.hours.low <= t.hours.high
                and t.risks
                and t.assumptions
                and set(t.dependencies) <= ids
                for t in tasks
            )
        )
    readings = {
        "requirement": [
            r.description
            for r in requirements
            if not r.explicitly_excluded and r.kind != "business"
        ],
        "goal": result.proposal.scope.objectives,
        "question": [q.question for q in result.analysis.clarifications.questions],
        "constraint": [q.quote for q in result.analysis.constraints],
        "exclusion": result.proposal.scope.exclusions,
        "custom": [
            r.description
            for t in result.estimates.tasks
            for r in requirements
            if r.id == t.requirement_id and t.kind == "custom"
        ],
        "grounding": [
            e
            for m in result.knowledge.matches
            if m.mode in {"existing", "configuration"} and m.citations
            for e in m.excerpts
        ],
        "document": [render(result, None)["proposal"]],
    }
    return matches(readings[kind])


async def main(
    resume: bool = False, model_filter: str | None = None, refresh: str | None = None
):
    cfg = Settings.from_env()
    async with httpx.AsyncClient(timeout=60, follow_redirects=False) as http:
        kb = KnowledgeBrain(http, str(cfg.knowledge_url))
        report = {
            "knowledge_health": await kb.json("GET", "health"),
            "actual_cost_usd": None,
            "cost_note": "Provider responses lack billing totals; direct Gemini token counts exclude Task 1 calls.",
            "approval_note": "Approval is tested through isolated HTTP integration; no live provider involved.",
            "models": {},
        }
        target = HERE / os.getenv("SOW_EVAL_REPORT", "results.json")

        if resume and target.exists():
            previous = json.loads(target.read_text(encoding="utf-8"))
            report["models"] = previous["models"]

        def save():
            target.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

        async def run(model_name):
            model = Gemini(
                http, cfg.gemini_key.get_secret_value(), model_name, measure=True
            )
            workflow = Workflow(
                RequirementAnalyst(model, cfg.chunk_chars, cfg.overlap_turns),
                KnowledgeConsultant(model, kb, cfg.knowledge_parallel),
                EstimationEngineer(),
                ProposalWriter(),
                ScopeChangeAnalyst(model),
            )
            previous = report["models"].get(model_name, {})
            rows = previous.get("scenarios", {})
            model.metrics.extend(previous.get("gemini_calls", []))
            attempts = previous.get("prior_attempts", [])
            report["models"][model_name] = {
                "scenarios": rows,
                "gemini_calls": model.metrics,
                "prior_attempts": attempts,
            }
            base = None
            for name in ("marketplace", "association", "booking", "followup"):
                past = rows.get(name)
                if past and "proposal" in past and name != refresh:
                    if name == "marketplace":
                        base = Proposal.model_validate(past["proposal"])
                    continue
                if past and ("error" in past or name == refresh):
                    attempts.append(
                        {
                            "scenario": name,
                            **{
                                k: v
                                for k, v in past.items()
                                if k not in {"proposal", "change"}
                            },
                        }
                    )
                path = name if name != "followup" else "marketplace-followup"
                transcript = (SERVICE / "data/transcripts" / (path + ".txt")).read_text(
                    encoding="utf-8"
                )
                start = time.perf_counter()
                try:
                    change = None
                    if name == "followup":
                        if base is None:
                            rows[name] = {"skipped": "baseline unavailable"}
                            continue
                        result, change = await workflow.followup(
                            base,
                            FollowUpInput(
                                title=name,
                                transcript=transcript,
                                source="simulated",
                                baseline_version=1,
                            ),
                            name,
                        )
                    else:
                        result = await workflow.analyze(
                            MeetingInput(
                                title=name, transcript=transcript, source="simulated"
                            ),
                            name,
                        )
                        if name == "marketplace":
                            base = result
                    checks = [
                        {
                            "case": c["id"],
                            "label": c["label"],
                            "pass": assess(c, result, change),
                        }
                        for c in CASES
                        if c["scenario"] == name
                    ]
                    rows[name] = {
                        "ms": round((time.perf_counter() - start) * 1000, 1),
                        "checks": checks,
                        "proposal": result.model_dump(mode="json"),
                        "change": change.model_dump(mode="json") if change else None,
                    }
                except AgentError as exc:
                    rows[name] = {
                        "error": exc.stage,
                        "http_status": exc.status,
                        "ms": round((time.perf_counter() - start) * 1000, 1),
                    }
                save()
                print(model_name, name, rows[name].get("error", "complete"), flush=True)
                if rows[name].get("http_status") == 429:
                    for remaining in (
                        "marketplace",
                        "association",
                        "booking",
                        "followup",
                    ):
                        rows.setdefault(remaining, {"skipped": "Gemini quota response"})
                    break
            save()

        await asyncio.gather(
            *(
                run(name)
                for name in (
                    [model_filter]
                    if model_filter
                    else dict.fromkeys([cfg.model, "gemini-2.5-flash"])
                )
            )
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--model")
    parser.add_argument(
        "--refresh", choices=["marketplace", "association", "booking", "followup"]
    )
    args = parser.parse_args()
    if args.refresh and not args.resume:
        parser.error("--refresh requires --resume")
    asyncio.run(main(args.resume, args.model, args.refresh))

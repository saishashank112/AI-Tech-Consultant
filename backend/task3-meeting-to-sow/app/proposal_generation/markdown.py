import re

from app.schemas.contracts import HourEstimates, Proposal, ScopeChangeReport


def plain(value: str) -> str:
    # Treat transcript and reviewer text as plain text, including in client copies.
    compact = " ".join(value.split())
    return re.sub(r"([<>\[\]*_`|!\\])", r"\\\1", compact)


def hours(estimate: HourEstimates) -> str:
    return f"{estimate.low}–{estimate.high} person-hours"


def block(label: str, rows: list[str]) -> str:
    return (
        f"\n## {label}\n\n"
        + (
            "\n".join("- " + plain(item) for item in rows)
            if rows
            else "- None recorded"
        )
        + "\n"
    )


def render(value: Proposal, change: ScopeChangeReport | None) -> dict[str, str]:
    proposal, analysis = value.proposal, value.analysis
    scope = proposal.scope
    included = set(scope.included)
    scope_md = "# Scope of work\n"
    scope_md += block("Objectives", scope.objectives)
    scope_md += block(
        "Included work",
        [
            f"{r.id} · {r.description}"
            for r in analysis.all_requirements()
            if r.id in included
        ],
    )
    scope_md += block(
        "Discovery only",
        [
            f"{r.id} - {r.description}"
            for r in analysis.all_requirements()
            if scope.requirement_status.get(r.id) == "discovery_required"
        ],
    )
    scope_md += block("Exclusions", scope.exclusions)
    scope_md += block(
        "Meeting constraints",
        [
            f"{item.transcript_ref or 'Transcript'}, turn {item.turn} · {item.quote}"
            for item in analysis.constraints
        ],
    )
    scope_md += block(
        "Open questions", [q.question for q in analysis.clarifications.questions]
    )
    scope_md += block("Milestones", scope.milestones) + block(
        "Deliverables", scope.deliverables
    )
    scope_md += block("Assumptions", scope.assumptions)
    citations = {}
    for match in value.knowledge.matches:
        for citation in match.citations:
            citations.setdefault(citation.url, citation.title)
    if citations:
        scope_md += (
            "\n## Verified references\n\n"
            + "\n".join(
                f"- {plain(title)} · <{url}>" for url, title in citations.items()
            )
            + "\n"
        )

    dev = "# Developer estimate\n\nPlanning range only. Unresolved build work is excluded.\n\n"
    dev += f"**Total estimated effort** {hours(value.estimates.total)}\n"
    for task in value.estimates.tasks:
        dev += f"\n## {task.id} · {plain(task.label)}\n\n{hours(task.hours)} · {task.kind}\n"
        dev += "\n- Dependencies · " + (", ".join(task.dependencies) or "None") + "\n"
        dev += (
            "\n".join("- " + plain(item) for item in task.assumptions + task.risks)
            + "\n"
        )
    client = f"# {plain(proposal.title)}\n\n{plain(proposal.summary)}\n\n"
    client += (
        f"**Planning estimate** {hours(value.estimates.total)}. Fee and delivery commitments require separate agreement.\n\n"
        + scope_md
    )
    documents = {"scope": scope_md, "estimates": dev, "proposal": client}
    if change is not None:
        summary = f"# Scope changes\n\nBaseline revision {change.baseline_version}\n\n"
        summary += f"**Additional planning allowance** {hours(change.additional)}\n"
        for item in change.changes:
            summary += f"\n## {item.action.replace('_', ' ').title()} · {item.current_id or item.previous_id}\n\n"
            summary += (
                plain(item.description)
                + "\n\n"
                + plain(item.rationale)
                + f"\n\nAdditional: {hours(item.additional)}\n"
            )
        summary += "\nRemoved and excluded work produces no additional-hours credit. Revised total effort is shown separately in the estimate.\n"
        documents["scope_changes"] = summary
    return documents

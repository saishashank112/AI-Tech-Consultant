import re

from app.schemas.contracts import (
    DevelopmentTasks,
    ExistingFeatureMatches,
    MeetingAnalysis,
    Proposal,
)

WORK = {
    "existing": ("existing", {"verification"}),
    "configuration": ("configuration", {"configuration", "verification"}),
    "custom": ("new_development", {"custom", "verification"}),
    "unsupported": ("discovery_required", {"discovery"}),
    "excluded": ("excluded", set()),
    "business": ("business_objective", set()),
}


def work_modes(
    analysis: MeetingAnalysis, knowledge: ExistingFeatureMatches
) -> dict[str, str]:
    requirements = analysis.all_requirements()
    matches = {match.requirement_id: match.mode for match in knowledge.matches}
    ids = {req.id for req in requirements}
    if (
        len(ids) != len(requirements)
        or len(matches) != len(knowledge.matches)
        or set(matches) != ids
    ):
        raise ValueError(
            "Knowledge assessment must cover each requirement exactly once"
        )
    return {
        req.id: "excluded"
        if req.explicitly_excluded
        else "business"
        if req.kind == "business"
        else "unsupported"
        if matches[req.id] == "not_applicable"
        else matches[req.id]
        for req in requirements
    }


def validate_estimates(modes: dict[str, str], estimates: DevelopmentTasks) -> None:
    seen: dict[str, str] = {}
    covered = set()
    for task in estimates.tasks:
        allowed = (
            WORK[modes[task.requirement_id]][1]
            if task.requirement_id in modes
            else set()
        )
        if task.kind not in allowed or task.id in seen:
            raise ValueError("Estimate task does not match its requirement status")
        if any(seen.get(parent) != task.requirement_id for parent in task.dependencies):
            raise ValueError(
                "Estimate dependency must refer to earlier work for the same requirement"
            )
        seen[task.id] = task.requirement_id
        covered.add(task.requirement_id)
    if covered != {key for key, mode in modes.items() if WORK[mode][1]}:
        raise ValueError("Estimate does not cover planned requirements")
    if (estimates.total.low, estimates.total.high) != (
        sum(t.hours.low for t in estimates.tasks),
        sum(t.hours.high for t in estimates.tasks),
    ):
        raise ValueError("Estimate totals do not reconcile")


def included_ids(modes: dict[str, str]) -> list[str]:
    return [
        key
        for key, mode in modes.items()
        if mode in {"existing", "configuration", "custom"}
    ]


def verify_release(proposal: Proposal) -> None:
    modes = work_modes(proposal.analysis, proposal.knowledge)
    validate_estimates(modes, proposal.estimates)
    if proposal.proposal.scope.included != included_ids(modes):
        raise ValueError("Regenerate the proposal to reconcile implementation scope")
    validate_explicit_exclusions(proposal)


def validate_explicit_exclusions(proposal: Proposal) -> None:
    scope = proposal.proposal.scope
    included = [
        row for row in proposal.analysis.all_requirements() if row.id in scope.included
    ]
    for line in scope.exclusions:
        words = line.casefold()
        if any(
            re.search(r"\b" + row.id.casefold() + r"\b", words)
            or words.strip(" .") == row.description.casefold().strip(" .")
            for row in included
        ):
            raise ValueError(
                "An exclusion names included work. Change that requirement through a follow-up."
            )

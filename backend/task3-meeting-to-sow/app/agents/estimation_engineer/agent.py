from app.schemas.contracts import (
    DevelopmentTask,
    DevelopmentTasks,
    ExistingFeatureMatches,
    HourEstimates,
    MeetingAnalysis,
)
from app.scope_analysis.integrity import work_modes

EFFORT = {
    "configuration": {"small": (1, 3), "medium": (3, 6), "large": (6, 12)},
    "custom": {"small": (6, 12), "medium": (12, 28), "large": (28, 56)},
    "verification": {"small": (1, 2), "medium": (2, 4), "large": (3, 6)},
    "discovery": {"small": (2, 4), "medium": (3, 6), "large": (5, 10)},
}


def total(tasks: list[DevelopmentTask]) -> HourEstimates:
    return HourEstimates(
        low=sum(t.hours.low for t in tasks), high=sum(t.hours.high for t in tasks)
    )


class EstimationEngineer:
    def estimate(
        self, analysis: MeetingAnalysis, knowledge: ExistingFeatureMatches
    ) -> DevelopmentTasks:
        by_id = work_modes(analysis, knowledge)
        tasks = []
        for req in analysis.all_requirements():
            if req.kind == "business" or req.explicitly_excluded:
                continue
            mode = by_id[req.id]
            kind, label, assumption, risk = {
                "configuration": (
                    "configuration",
                    "Configure",
                    "Required plan and admin access are available.",
                    "Account settings or plan entitlements can differ.",
                ),
                "existing": (
                    "verification",
                    "Verify existing behavior for",
                    "A test account and acceptance examples are supplied.",
                    "The documented capability may only partly cover the intended workflow.",
                ),
                "custom": (
                    "custom",
                    "Implement and test",
                    "Interfaces, credentials and acceptance criteria are agreed before work.",
                    "Vendor access, data quality and integration complexity can widen this range.",
                ),
                "unsupported": (
                    "discovery",
                    "Investigate",
                    "Discovery is time-boxed and includes feasibility only.",
                    "Implementation remains unestimated until scope and feasibility are confirmed.",
                ),
            }[mode]
            low, high = EFFORT[kind][req.effort]
            first = f"{req.id}-01"
            tasks.append(
                DevelopmentTask(
                    id=first,
                    requirement_id=req.id,
                    label=f"{label} requirement {req.id}",
                    kind=kind,
                    hours=HourEstimates(low=low, high=high),
                    assumptions=[assumption],
                    risks=[risk],
                )
            )
            if kind in {"configuration", "custom"}:
                tasks.append(
                    DevelopmentTask(
                        id=f"{req.id}-02",
                        requirement_id=req.id,
                        label="Verify acceptance and document handover",
                        kind="verification",
                        hours=HourEstimates(low=1, high=3),
                        dependencies=[first],
                        assumptions=["Client supplies representative test cases."],
                        risks=[
                            "Acceptance rework beyond the agreed cases is excluded."
                        ],
                    )
                )
        return DevelopmentTasks(tasks=tasks, total=total(tasks))

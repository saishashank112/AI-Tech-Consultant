from app.schemas.contracts import (
    ClientProposal,
    DevelopmentTasks,
    ExistingFeatureMatches,
    MeetingAnalysis,
    Proposal,
    ScopeOfWork,
)
from app.scope_analysis.integrity import (
    WORK,
    included_ids,
    validate_estimates,
    work_modes,
)


class ProposalWriter:
    def write(
        self,
        title: str,
        analysis: MeetingAnalysis,
        knowledge: ExistingFeatureMatches,
        estimates: DevelopmentTasks,
    ) -> Proposal:
        requirements = analysis.all_requirements()
        modes = work_modes(analysis, knowledge)
        validate_estimates(modes, estimates)
        included = included_ids(modes)
        unresolved = [key for key, mode in modes.items() if mode == "unsupported"]
        scope = ScopeOfWork(
            objectives=[
                r.description
                for r in analysis.business.goals
                if not r.explicitly_excluded
            ],
            included=included,
            requirement_status={key: WORK[mode][0] for key, mode in modes.items()},
            exclusions=[r.description for r in requirements if r.explicitly_excluded]
            + [
                f"Implementation for {key} is excluded pending discovery."
                for key in unresolved
            ],
            milestones=[
                "Confirm requirements and access",
                "Configure or develop the agreed scope",
                "Verify acceptance and hand over",
            ],
            deliverables=[
                "Requirements and acceptance checklist",
                "Verified configuration and agreed implementation",
                "Handover notes and open-items register",
            ],
            assumptions=[
                "Planning estimates are a range in person-hours. They are subject to access, discovery and acceptance criteria.",
                "Budget and target dates are discussion constraints. Fees and delivery dates require a separate agreement.",
                "The estimate excludes vendor fees, scope changes and unresolved implementation work.",
            ],
        )
        return Proposal(
            proposal=ClientProposal(
                title=title,
                summary="This proposal outlines the work, discovery items and acceptance milestones identified in the meeting.",
                scope=scope,
            ),
            analysis=analysis,
            knowledge=knowledge,
            estimates=estimates,
        )

from app.agents.estimation_engineer.agent import EstimationEngineer
from app.agents.knowledge_consultant.agent import KnowledgeConsultant
from app.agents.proposal_writer.agent import ProposalWriter
from app.agents.requirement_analyst.agent import RequirementAnalyst, organize
from app.change_detection.agent import ScopeChangeAnalyst
from app.schemas.contracts import (
    ExistingFeatureMatch,
    ExistingFeatureMatches,
    FollowUpInput,
    MeetingAnalysis,
    MeetingInput,
    Proposal,
    ScopeChangeReport,
)


class Workflow:
    def __init__(
        self,
        analyst: RequirementAnalyst,
        consultant: KnowledgeConsultant,
        estimator: EstimationEngineer,
        writer: ProposalWriter,
        changes: ScopeChangeAnalyst,
    ):
        self.analyst, self.consultant = analyst, consultant
        self.estimator, self.writer, self.changes = estimator, writer, changes

    async def extract(self, input: MeetingInput, ref: str) -> MeetingAnalysis:
        analysis = await self.analyst.analyze(input.transcript)
        for evidence in (
            [e for r in analysis.all_requirements() for e in r.evidence]
            + [e for q in analysis.clarifications.questions for e in q.evidence]
            + analysis.constraints
        ):
            evidence.transcript_ref = ref
        return analysis

    async def analyze(self, input: MeetingInput, ref: str) -> Proposal:
        analysis = await self.extract(input, ref)
        knowledge = await self.consultant.consult(analysis)
        return self.writer.write(
            input.title,
            analysis,
            knowledge,
            self.estimator.estimate(analysis, knowledge),
        )

    async def followup(
        self, base: Proposal, input: FollowUpInput, ref: str
    ) -> tuple[Proposal, ScopeChangeReport]:
        extracted = await self.extract(input, ref)
        analysis, changes = await self.changes.compare(base.analysis, extracted)
        touched = {c.current_id for c in changes if c.action in {"added", "modified"}}
        fresh = await self.consultant.consult(
            organize(
                [r for r in analysis.all_requirements() if r.id in touched], analysis
            )
        )
        matches = {m.requirement_id: m for m in base.knowledge.matches + fresh.matches}
        removed = {c.previous_id for c in changes if c.action == "removed"}
        for r in analysis.all_requirements():
            if r.id in removed or r.id not in matches:
                matches[r.id] = ExistingFeatureMatch(
                    requirement_id=r.id,
                    mode="not_applicable",
                    explanation="Excluded from revised scope.",
                )
        knowledge = ExistingFeatureMatches(matches=list(matches.values()))
        analysis.constraints = base.analysis.constraints + analysis.constraints
        questions = {
            q.question.casefold(): q
            for q in base.analysis.clarifications.questions
            + analysis.clarifications.questions
        }
        analysis.clarifications.questions = list(questions.values())
        estimates = self.estimator.estimate(analysis, knowledge)
        return self.writer.write(
            base.proposal.title, analysis, knowledge, estimates
        ), self.changes.summarize(input.baseline_version, base, estimates, changes)

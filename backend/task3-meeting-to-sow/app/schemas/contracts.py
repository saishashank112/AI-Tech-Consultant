from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Text = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)
]
ReqId = Annotated[str, StringConstraints(pattern=r"^R[0-9]{3,}$")]
Narrative = list[Text]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, str_strip_whitespace=True)


class MeetingInput(Contract):
    title: Text
    transcript: Annotated[str, StringConstraints(min_length=10, max_length=100000)]
    source: Literal["simulated", "provided_transcript"] = "provided_transcript"


class FollowUpInput(MeetingInput):
    baseline_version: int = Field(ge=1)


class Evidence(Contract):
    turn: int = Field(ge=1)
    quote: Text
    transcript_ref: str | None = None


class RequirementCandidate(Contract):
    kind: Literal["business", "functional", "nonfunctional"]
    description: Text
    evidence: list[Evidence] = Field(min_length=1, max_length=8)
    product_query: Text | None = None
    effort: Literal["small", "medium", "large"] = "medium"
    explicitly_custom: bool = False
    explicitly_excluded: bool = False


class Requirement(RequirementCandidate):
    id: ReqId
    evidence: list[Evidence] = Field(min_length=1)


class BusinessRequirements(Contract):
    goals: list[Requirement]


class FunctionalRequirements(Contract):
    functional: list[Requirement]
    nonfunctional: list[Requirement]


class ClarificationQuestion(Contract):
    question: Text
    evidence: list[Evidence] = Field(min_length=1, max_length=8)


class ClarificationQuestions(Contract):
    questions: list[ClarificationQuestion]


class Extraction(Contract):
    requirements: list[RequirementCandidate] = Field(max_length=80)
    questions: list[ClarificationQuestion] = Field(max_length=40)
    constraints: list[Evidence] = Field(max_length=40)


class MeetingAnalysis(Contract):
    business: BusinessRequirements
    requirements: FunctionalRequirements
    clarifications: ClarificationQuestions
    constraints: list[Evidence]
    chunk_count: int = Field(ge=1)

    def all_requirements(self) -> list[Requirement]:
        return sorted(
            self.business.goals
            + self.requirements.functional
            + self.requirements.nonfunctional,
            key=lambda item: int(item.id[1:]),
        )


class Citation(Contract):
    article: Text
    title: Text
    url: Text


class ExistingFeatureMatch(Contract):
    requirement_id: ReqId
    mode: Literal[
        "existing", "configuration", "custom", "unsupported", "not_applicable"
    ]
    explanation: Text
    citations: list[Citation] = Field(default_factory=list, max_length=4)
    excerpts: list[Text] = Field(default_factory=list, max_length=4)
    escalation_id: str | None = None

    @model_validator(mode="after")
    def grounded(self):
        if self.mode in {"configuration", "existing"} and (
            not self.citations or not self.excerpts
        ):
            raise ValueError("Product claims require verified evidence")
        return self


class ExistingFeatureMatches(Contract):
    matches: list[ExistingFeatureMatch]


class HourEstimates(Contract):
    low: int = Field(ge=0)
    high: int = Field(ge=0)

    @model_validator(mode="after")
    def ordered(self):
        if self.low > self.high:
            raise ValueError("Hours must be ordered")
        return self


class DevelopmentTask(Contract):
    id: Text
    requirement_id: ReqId
    label: Text
    kind: Literal["configuration", "custom", "verification", "discovery"]
    hours: HourEstimates
    dependencies: list[str] = Field(default_factory=list)
    assumptions: Narrative = Field(min_length=1)
    risks: Narrative = Field(min_length=1)


class DevelopmentTasks(Contract):
    tasks: list[DevelopmentTask]
    total: HourEstimates


class ScopeOfWork(Contract):
    objectives: Narrative
    included: list[ReqId]
    requirement_status: dict[ReqId, str] = Field(default_factory=dict)
    exclusions: Narrative
    milestones: Narrative = Field(min_length=1)
    deliverables: Narrative = Field(min_length=1)
    assumptions: Narrative = Field(min_length=1)


class ClientProposal(Contract):
    title: Text
    summary: Text
    scope: ScopeOfWork


class Proposal(Contract):
    proposal: ClientProposal
    analysis: MeetingAnalysis
    knowledge: ExistingFeatureMatches
    estimates: DevelopmentTasks


class ChangeDecision(Contract):
    action: Literal["added", "modified", "removed", "out_of_scope", "unchanged"]
    previous_id: ReqId | None = None
    followup_id: ReqId
    revised_description: Text | None = None
    rationale: Text


class ChangePlan(Contract):
    decisions: list[ChangeDecision]


class ScopeChange(Contract):
    action: Literal["added", "modified", "removed", "out_of_scope"]
    previous_id: ReqId | None = None
    current_id: ReqId | None = None
    description: Text
    evidence: list[Evidence] = Field(min_length=1)
    rationale: Text
    additional: HourEstimates


class ScopeChangeReport(Contract):
    baseline_version: int = Field(ge=1)
    changes: list[ScopeChange]
    additional: HourEstimates


class ReviewVersion(Contract):
    version: int = Field(ge=1)
    note: Annotated[str, StringConstraints(max_length=1200)] = ""


class ProposalEdit(ReviewVersion):
    summary: Text
    assumptions: Narrative = Field(min_length=1, max_length=20)
    exclusions: Narrative = Field(max_length=80)

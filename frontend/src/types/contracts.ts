export type Citation = { article: string; title: string; url: string };
export type Answer = {
  answer: string;
  citations: Citation[];
  reason: string | null;
  escalation_id: string | null;
};
export type Health = {
  status: string;
  articles: number;
  indexed: number;
  claude_configured: boolean;
  gemini_configured: boolean;
  model: string | null;
  daily: boolean;
  ingest: { phase: string };
};
export type Article = {
  id: string;
  url: string;
  title: string;
  modified: string;
  category: string;
  text: string;
  images: { url: string; alt: string; file: string }[];
};

export type Reply = { subject: string; body: string };
export type EmailInput = Reply & { from: string };
export type Draft = Reply & {
  classification: {
    intent: string;
    priority: string;
    sentiment: string;
    request: string;
    missing: string[];
    product: boolean;
    uncertain: boolean;
  };
  evidence: Answer | null;
  reviewReason: string | null;
  promptVersion: number;
  automatedCandidate: boolean;
};
export type Email = {
  id: string;
  email: EmailInput;
  status: string;
  revision: number;
  draft: Draft | null;
  created: string;
  delivery?: { mode: string; reply: Reply; timestamp: string } | null;
};
export type Counts = {
  reviews: number;
  accepted: number;
  edited: number;
  rejected: number;
  acceptanceRate: number | null;
  editRate: number | null;
};
export type Analytics = Counts & {
  byCategory: Record<string, Counts>;
  byPrompt: Record<string, Counts>;
};
export type Feedback = {
  id: number;
  emailId: string;
  category: string;
  action: string;
  timestamp: string;
  original: EmailInput;
  final: Reply;
};
export type Category = {
  category: string;
  version: number;
  consecutive: number;
  threshold: number;
  eligible: boolean;
  active: boolean;
  policy: { enabled: boolean; approver: string | null } | null;
};
export type Audit = {
  event: string;
  at: string;
  category?: string;
  reason?: string;
  id?: string;
};
export type Automation = { categories: Category[]; audit: Audit[] };

export type MeetingInput = {
  title: string;
  transcript: string;
  source: "simulated" | "provided_transcript";
};
export type Version = {
  version: number;
  status: string;
  parent: number | null;
  created: string;
};
export type TurnEvidence = {
  turn: number;
  quote: string;
  transcript_ref: string | null;
};
export type Requirement = {
  id: string;
  kind: string;
  description: string;
  evidence: TurnEvidence[];
  explicitly_excluded: boolean;
};
export type Analysis = {
  business: { goals: Requirement[] };
  requirements: { functional: Requirement[]; nonfunctional: Requirement[] };
  clarifications: {
    questions: { question: string; evidence: TurnEvidence[] }[];
  };
  constraints: TurnEvidence[];
  chunk_count: number;
};
export type Range = { low: number; high: number };
export type Scope = {
  objectives: string[];
  included: string[];
  exclusions: string[];
  milestones: string[];
  deliverables: string[];
  assumptions: string[];
};
export type Proposal = {
  proposal: { title: string; summary: string; scope: Scope };
  analysis: Analysis;
  knowledge: {
    matches: {
      requirement_id: string;
      mode: string;
      explanation: string;
      citations: Citation[];
      excerpts: string[];
    }[];
  };
  estimates: {
    total: Range;
    tasks: {
      id: string;
      requirement_id: string;
      label: string;
      kind: string;
      hours: Range;
      dependencies: string[];
      assumptions: string[];
      risks: string[];
    }[];
  };
};
export type ScopeChange = {
  baseline_version: number;
  additional: Range;
  changes: {
    action: string;
    previous_id: string | null;
    current_id: string | null;
    description: string;
    evidence: TurnEvidence[];
    rationale: string;
    additional: Range;
  }[];
};
export type ProposalVersion = {
  integrity_issue?: string | null;
  version: number;
  status: string;
  content: Proposal;
  markdown: {
    proposal: string;
    scope: string;
    estimates: string;
    scope_changes?: string;
  };
  scope_changes: ScopeChange | null;
};
export type Meeting = {
  id: string;
  meeting: MeetingInput;
  analyzed: boolean;
  analysis: Analysis | null;
  versions: Version[];
  audit: {
    event: string;
    version: number | null;
    note: string;
    created: string;
  }[];
  followups: { id: string; version: number; meeting: MeetingInput }[];
};
export type Meta = {
  targets: Record<"knowledge" | "inbox" | "meetings", string>;
  models: Record<"inbox" | "meetings", string>;
  bridge: string;
};

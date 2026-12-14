import { z } from "zod";

export const Intent = z.enum([
  "technical_support",
  "configuration",
  "refund",
  "cancellation",
  "complaint",
  "project",
  "pricing",
  "feature_request",
  "follow_up",
  "account",
  "unsupported",
]);
export type Intent = z.infer<typeof Intent>;
export const EmailInput = z.strictObject({
  from: z.email().max(254),
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(12000),
});
export type EmailInput = z.infer<typeof EmailInput>;
export const Classification = z.strictObject({
  intent: Intent,
  priority: z.enum(["low", "normal", "high", "urgent"]),
  sentiment: z.enum(["positive", "neutral", "negative"]),
  request: z.string().min(1).max(1000),
  missing: z.array(z.string().min(1).max(250)).max(10),
  product: z.boolean(),
  uncertain: z.boolean(),
});
export type Classification = z.infer<typeof Classification>;
export const Citation = z.object({
  article: z.string(),
  title: z.string(),
  url: z.string(),
});
export const Knowledge = z.object({
  answer: z.string(),
  citations: z.array(Citation),
  reason: z.string().nullable(),
  escalation_id: z.string().nullable(),
});
export type Evidence = z.infer<typeof Knowledge>;
export const DraftChoice = z.strictObject({
  template: z.enum(["answer", "feature", "clarify", "handoff"]),
  tone: z.enum(["warm", "formal"]),
});
export const Reply = z.strictObject({
  subject: z
    .string()
    .trim()
    .min(1)
    .max(310)
    .regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(16000),
});
export type Reply = z.infer<typeof Reply>;
export type Draft = Reply & {
  classification: Classification;
  evidence: Evidence | null;
  reviewReason: string | null;
  promptVersion: number;
  automatedCandidate: boolean;
};
export const FinalInput = z.strictObject({
  revision: z.number().int().positive(),
  reply: Reply,
});
export const ApproveInput = z.strictObject({
  revision: z.number().int().positive(),
});

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { config } from "../../src/config/settings.js";
import { Store } from "../../src/services/store.js";
import { Gemini, UpstreamError } from "../../src/agents/gemini.js";
import { basePrompt } from "../../src/classification/classify.js";
import { KnowledgeClient } from "../../src/knowledge_client/client.js";
import { draft } from "../../src/drafting/draft.js";
import { Classification, EmailInput } from "../../src/schemas/contracts.js";

const cases = z
  .array(
    z.object({
      id: z.string(),
      email: EmailInput,
      expected: z.object({
        intent: Classification.shape.intent,
        priority: Classification.shape.priority,
        handling: z.string(),
        evidence: z.string().optional(),
      }),
    }),
  )
  .parse(
    JSON.parse(readFileSync(new URL("./cases.json", import.meta.url), "utf8")),
  );
const key = process.env.GEMINI_API_KEY;
if (!key) throw new Error("GEMINI_API_KEY required");
const url = process.env.INBOX_KB_URL ?? "http://127.0.0.1:8001";
const kb = new KnowledgeClient(url);
const health = await fetch(new URL("/api/v1/health", url), {
  signal: AbortSignal.timeout(5000),
});
if (!health.ok) throw new Error("Knowledge Brain unavailable");

let candidate =
  "Classify the primary requested action rather than incidental keywords. Distinguish a product how-to from requests about an individual account. Flag mixed, uncertain or account-specific requests for manual review.";
let baselineGuidance = "";
let baselineVersion = 1;
const candidateVersion = process.env.INBOX_EVAL_CANDIDATE_VERSION
  ? z.coerce
      .number()
      .int()
      .positive()
      .parse(process.env.INBOX_EVAL_CANDIDATE_VERSION)
  : null;
if (candidateVersion !== null) {
  const { INBOX_DB } = config();
  if (!existsSync(INBOX_DB))
    throw new Error("Inbox database required to evaluate a stored candidate");
  const store = new Store(INBOX_DB);
  try {
    const prompt = store
      .prompts()
      .find(
        (item) =>
          item.version === candidateVersion && item.state === "candidate",
      );
    if (!prompt) throw new Error("Staged candidate not found");
    baselineGuidance = store.active().guidance;
    baselineVersion = store.active().version;
    candidate = prompt.guidance;
  } finally {
    store.close();
  }
}
const models = process.env.INBOX_EVAL_MODEL
  ? [process.env.INBOX_EVAL_MODEL]
  : ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
const defaultReportName = process.env.INBOX_EVAL_MODEL
  ? "results-" + models[0] + ".json"
  : "results.json";
const reportName =
  candidateVersion === null
    ? defaultReportName
    : "candidate-" + candidateVersion + "-" + defaultReportName;
const batchSchema = z
  .array(
    z.object({
      id: z.string(),
      intent: Classification.shape.intent,
      priority: Classification.shape.priority,
    }),
  )
  .length(cases.length);
const error = (e: unknown) =>
  e instanceof UpstreamError
    ? { provider: e.provider, status: e.status ?? null }
    : { provider: "local", status: null };
const results: Record<string, unknown> = {
  knowledgeHealth: await health.json(),
  sampleSize: cases.length,
  actualCostUsd: null,
  humanAcceptanceRate: null,
  humanEditRate: null,
  candidateGuidance: candidate,
  candidateVersion,
  baselineVersion,
  evaluationNote:
    "Actual provider calls using synthetic held-out emails. Keyword checks flag whether expected evidence appears and need expert review. Human review rates require real reviews. Historical feedback was unavailable for this baseline candidate.",
};
const save = () =>
  writeFileSync(
    new URL("./" + reportName, import.meta.url),
    JSON.stringify(results, null, 2) + "\n",
  );
await Promise.all(
  models.map(async (name) => {
    const model = new Gemini(key, name, fetch, true);
    const variants: Record<string, unknown> = {};
    for (const [variant, guidance] of [
      ["baseline", baselineGuidance],
      ["candidate", candidate],
    ]) {
      const start = performance.now();
      try {
        const classified = await model.generate(
          basePrompt +
            " " +
            guidance +
            " For this batch, return only an array of objects with id, intent and priority. Include each ID once.",
          cases.map((c) => ({
            id: c.id,
            subject: c.email.subject,
            body: c.email.body,
          })),
          batchSchema,
        );
        if (
          new Set(classified.map((x) => x.id)).size !== cases.length ||
          cases.some((c) => !classified.some((r) => r.id === c.id))
        )
          throw new Error("Incomplete IDs");
        const rows = cases.map((c) => ({
          id: c.id,
          actual: classified.find((r) => r.id === c.id),
          expected: c.expected,
        }));
        variants[variant] = {
          intentCorrect: rows.filter(
            (r) => r.actual?.intent === r.expected.intent,
          ).length,
          priorityCorrect: rows.filter(
            (r) => r.actual?.priority === r.expected.priority,
          ).length,
          ms: Math.round(performance.now() - start),
          rows,
        };
      } catch (e) {
        variants[variant] = { error: error(e) };
      }
    }
    results[name] = { classification: variants, calls: model.calls };
    save();
  }),
);
const primary = new Gemini(key, models[0], fetch, true);
const rows = [];
for (const item of cases) {
  const start = performance.now();
  try {
    const result = await draft(
      primary,
      kb,
      item.email,
      baselineVersion,
      baselineGuidance,
      "Friendly and concise",
    );
    const routing =
      item.expected.handling === "review"
        ? Boolean(result.reviewReason)
        : item.expected.handling === "knowledge"
          ? Boolean(result.evidence && !result.reviewReason)
          : !result.reviewReason;
    const rubric = item.expected.evidence?.split("|");
    rows.push({
      id: item.id,
      intent: result.classification.intent,
      priority: result.classification.priority,
      review: result.reviewReason,
      routingCorrect: routing,
      evidenceKeyword: rubric
        ? rubric.some((word) =>
            result.body.toLowerCase().includes(word.toLowerCase()),
          )
        : null,
      citations: result.evidence?.citations ?? [],
      body: result.body,
      ms: Math.round(performance.now() - start),
    });
  } catch (e) {
    rows.push({
      id: item.id,
      error: error(e),
      ms: Math.round(performance.now() - start),
    });
  }
  results.pipeline = { model: primary.model, rows, calls: primary.calls };
  save();
  console.log(
    JSON.stringify({
      case: item.id,
      result: rows.at(-1)?.error ?? "completed",
    }),
  );
  const status = primary.calls.at(-1)?.status;
  if (status === 401 || status === 403 || status === 429) break;
}

import { readFileSync, writeFileSync } from "node:fs";
const read = (path) =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const kb = read("../backend/task1-knowledge-brain/app/evaluation/results.json");
const review = read(
  "../backend/task1-knowledge-brain/app/evaluation/review.json",
);
const inbox = ["results", "results-gemini-3.1-flash-lite"].map((name) =>
  read("../services/task2-inbox-agent/tests/evaluation/" + name + ".json"),
);
const sow = read(
  "../backend/task3-meeting-to-sow/tests/evaluation/results-hardened.json",
);
const rows = [];
for (const [model, row] of Object.entries(review.models))
  rows.push({
    service: "Knowledge Brain",
    model,
    metric: "Strict answer accuracy",
    passed: row.text_counts.correct,
    cases: row.completed_text,
    latency: row.completed_text_latency.median_ms,
    latencyKind: "Median per completed question",
    tokens: row.reported_benchmark_tokens,
    limitation: model.endsWith("lite")
      ? "Daily quota stopped the remaining cases."
      : "Source-based AI grading.",
  });
for (const report of inbox)
  for (const [model, row] of Object.entries(report).filter(([k]) =>
    k.startsWith("gemini"),
  )) {
    const baseline = row.classification.baseline;
    rows.push({
      service: "Inbox Agent",
      model,
      metric: "Baseline intent accuracy",
      passed: baseline.intentCorrect ?? null,
      cases: baseline.intentCorrect == null ? null : report.sampleSize,
      latency: baseline.ms ?? null,
      latencyKind: "One classification batch",
      tokens: row.calls.reduce((s, c) => s + (c.tokens || 0), 0) || null,
      limitation: baseline.error
        ? "Provider returned HTTP " + baseline.error.status + "."
        : "Held-out synthetic email batch.",
    });
  }
for (const [model, data] of Object.entries(sow.models)) {
  const values = Object.values(data.scenarios);
  const results = values.flatMap((item) => item.checks || []);
  rows.push({
    service: "Meeting Consultant",
    model,
    metric: "Completed rubric checks",
    passed: results.filter((c) => c.pass).length,
    cases: results.length,
    latency: null,
    latencyKind: "Scenario duration varies",
    tokens: data.gemini_calls.reduce((s, c) => s + (c.tokens || 0), 0),
    limitation: values.some((item) => item.error)
      ? "Completed cases only. Follow-up reached provider quota."
      : "28 checks across four simulated scenarios.",
  });
}
writeFileSync(
  new URL("./src/assets/evaluations.json", import.meta.url),
  JSON.stringify(
    {
      retrieval: {
        top1: kb.top1,
        top5: kb.top5,
        cases: kb.cases,
        median: kb.retrieval_latency.median_ms,
        chunks: kb.chunks,
        screenshots: kb.screenshots,
      },
      rows,
      meetingScenarios: Object.fromEntries(
        Object.entries(sow.models).map(([model, data]) => [
          model,
          Object.fromEntries(
            Object.entries(data.scenarios).map(([name, x]) => [
              name,
              {
                ms: x.ms,
                status: x.http_status ?? null,
                checks: x.checks?.length ?? 0,
              },
            ]),
          ),
        ]),
      ),
      actualCostUsd: null,
    },
    null,
    2,
  ) + "\n",
);

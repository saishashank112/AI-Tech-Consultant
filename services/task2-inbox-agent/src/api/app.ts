import { timingSafeEqual } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";
import { UpstreamError, type Model } from "../agents/gemini.js";
import { draft } from "../drafting/draft.js";
import type { KnowledgeClient } from "../knowledge_client/client.js";
import {
  EmailInput,
  FinalInput,
  ApproveInput,
  Intent,
} from "../schemas/contracts.js";
import { Conflict, Missing, type Store } from "../services/store.js";
import { proposeFromFeedback } from "../learning/improve.js";

const page = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});
const approver = z.string().trim().min(1).max(100);
export function createApp(
  store: Store,
  model: Model,
  kb: Pick<KnowledgeClient, "lookup">,
  token: string,
  voice: string,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    "/api/v1",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      const expected = Buffer.from("Bearer " + token);
      const actual = Buffer.from(req.get("Authorization") ?? "");
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      ) {
        res.status(401).json({ error: "unauthorized" });
        return;
      }
      next();
    },
    express.json({ limit: "64kb" }),
  );
  const v = express.Router();
  app.use("/api/v1", v);
  v.post("/emails", (req, res) => {
    res.status(201).json(store.create(EmailInput.parse(req.body)));
  });
  v.get("/emails", (req, res) => {
    const q = page.parse(req.query);
    res.json(store.list(q.limit, q.offset));
  });
  v.get("/emails/:id", (req, res) => {
    res.json(store.detail(req.params.id));
  });
  v.post("/emails/:id/draft", async (req, res) => {
    const mail = store.get(req.params.id);
    if (!["received", "drafted"].includes(mail.status))
      throw new Conflict("Email already finalized");
    const prompt = store.active();
    const result = await draft(
      model,
      kb,
      mail.email,
      prompt.version,
      prompt.guidance,
      voice,
    );
    res.json(store.putDraft(mail.id, mail.revision, result));
  });
  v.post("/emails/:id/approve", (req, res) => {
    const { revision } = ApproveInput.parse(req.body);
    res.json(store.finalize(req.params.id, revision, "approved"));
  });
  for (const [path, action] of [
    ["edit", "edited"],
    ["reject", "rejected"],
  ] as const) {
    v.post("/emails/:id/" + path, (req, res) => {
      const { revision, reply } = FinalInput.parse(req.body);
      res.json(
        store.finalize(
          z.string().parse(req.params.id),
          revision,
          action,
          reply,
        ),
      );
    });
  }
  v.get("/analytics", (_req, res) => {
    res.json(store.analytics());
  });
  v.get("/feedback", (req, res) => {
    const q = page.parse(req.query);
    res.json(store.feedback(q.limit, q.offset));
  });
  v.get("/automation/status", (req, res) => {
    const q = page.parse(req.query);
    res.json({
      categories: Intent.options.map((i) => store.automation(i)),
      audit: store.audit(q.limit, q.offset),
    });
  });
  v.put("/automation/policy/:category", (req, res) => {
    const body = z
      .strictObject({ enabled: z.boolean(), approver })
      .parse(req.body);
    res.json(
      store.setPolicy(
        Intent.parse(req.params.category),
        body.enabled,
        body.approver,
      ),
    );
  });
  v.post("/automation/review/:id", (req, res) => {
    const body = z
      .strictObject({ passed: z.boolean(), reviewer: approver })
      .parse(req.body);
    res.json(store.reviewAutomation(req.params.id, body.passed, body.reviewer));
  });
  v.get("/prompts", (_req, res) => {
    res.json(store.prompts());
  });
  v.post("/prompts/propose", (_req, res) => {
    res.status(201).json(proposeFromFeedback(store));
  });
  v.post("/prompts/:version/activate", (req, res) => {
    const body = z
      .strictObject({
        approver,
        evaluation: z.strictObject({
          dataset: z.string().trim().min(1).max(200),
          baseline: z.number().min(0).max(1),
          candidate: z.number().min(0).max(1),
          cases: z.number().int().min(20),
        }),
      })
      .parse(req.body);
    res.json(
      store.activate(
        z.coerce.number().int().positive().parse(req.params.version),
        body.approver,
        body.evaluation,
      ),
    );
  });
  app.use((_req, res) => {
    res.status(404).json({ error: "not_found" });
  });
  const handle: ErrorRequestHandler = (error, _req, res, _next) => {
    const status =
      error instanceof z.ZodError
        ? 422
        : error instanceof Conflict
          ? 409
          : error instanceof Missing
            ? 404
            : error instanceof UpstreamError
              ? 503
              : error.status === 413
                ? 413
                : error.status === 400
                  ? 400
                  : 500;
    console.warn(
      JSON.stringify({
        event: "request_error",
        status,
        ...(error instanceof UpstreamError
          ? { upstream: error.provider, upstreamStatus: error.status }
          : {}),
      }),
    );
    res.status(status).json({
      error: (
        {
          422: "invalid_input",
          409: "conflict",
          404: "not_found",
          503: "upstream_unavailable",
          413: "payload_too_large",
          400: "invalid_json",
          500: "internal_error",
        } as Record<number, string>
      )[status],
    });
  };
  app.use(handle);
  return app;
}

import type { Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/api/app.js";
import { Store } from "../../src/services/store.js";
import type { Model } from "../../src/agents/gemini.js";
import type { Draft } from "../../src/schemas/contracts.js";
import { featureBody } from "../../src/drafting/draft.js";

const feature = {
  from: "a@example.test",
  subject: "Suggestion",
  body: "Please add calendar views.",
};
const token = "integration-test-token-unused-outside-tests";
let folder: string;
let store: Store;
let server: Server;
let base: string;
const lookup = vi.fn();
const model: Model = {
  async generate(instruction, input, schema) {
    const body = JSON.stringify(input);
    const special = body.includes("mailbox");
    const refund = body.includes("refund");
    return schema.parse(
      instruction.startsWith("Classify")
        ? {
            intent: special
              ? "configuration"
              : refund
                ? "refund"
                : "feature_request",
            priority: special || refund ? "normal" : "low",
            sentiment: "neutral",
            request: special ? "Where is the mailbox?" : "Feature suggestion",
            missing: [],
            product: special,
            uncertain: false,
          }
        : {
            template: special ? "answer" : refund ? "handoff" : "feature",
            tone: "warm",
          },
    );
  },
};
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), "inbox-test-"));
  store = new Store(join(folder, "test.sqlite"));
  lookup.mockReset();
  server = await new Promise<Server>((resolve) => {
    const listening = createApp(
      store,
      model,
      { lookup },
      token,
      "friendly",
    ).listen(0, "127.0.0.1", () => resolve(listening));
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("bad listener");
  base = "http://127.0.0.1:" + address.port + "/api/v1";
});
afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  store.close();
  rmSync(folder, { recursive: true, force: true });
});
const request = (
  path: string,
  method = "GET",
  payload?: unknown,
  authorized = true,
) =>
  fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(authorized ? { authorization: "Bearer " + token } : {}),
    },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
async function open(email = feature) {
  const created = await request("/emails", "POST", email);
  expect(created.status).toBe(201);
  return (await created.json()) as { id: string; revision: number };
}
async function create(email = feature) {
  const row = await open(email);
  const result = await request("/emails/" + row.id + "/draft", "POST");
  expect(result.status).toBe(200);
  return (await result.json()) as {
    id: string;
    revision: number;
    draft: Draft;
    status: string;
  };
}
async function act(
  row: { id: string; revision: number },
  action: string,
  reply?: { subject: string; body: string },
) {
  return request("/emails/" + row.id + "/" + action, "POST", {
    revision: row.revision,
    ...(reply ? { reply } : {}),
  });
}
async function policy(enabled: boolean) {
  return request("/automation/policy/feature_request", "PUT", {
    enabled,
    approver: "test supervisor",
  });
}
describe("inbox HTTP and SQLite", () => {
  it("validates auth, input, knowledge failures and human workflows", async () => {
    expect((await request("/emails", "GET", undefined, false)).status).toBe(
      401,
    );
    expect(
      (await request("/emails", "POST", { ...feature, from: "bad" })).status,
    ).toBe(422);
    expect((await request("/emails/missing")).status).toBe(404);
    expect((await request("/emails?limit=101")).status).toBe(422);
    expect(
      (
        await fetch(base + "/emails", {
          method: "POST",
          headers: {
            authorization: "Bearer " + token,
            "content-type": "application/json",
          },
          body: "{",
        })
      ).status,
    ).toBe(400);
    lookup.mockResolvedValueOnce(null);
    const uncertain = await create({
      ...feature,
      body: "Where are the mailbox settings?",
    });
    expect(uncertain.draft.reviewReason).toBe("insufficient_evidence");
    const mail = await create();
    expect(mail.draft.body).toBe(featureBody);
    expect((await act(mail, "approve")).status).toBe(200);
    expect((await act(mail, "approve")).status).toBe(409);
    const known = {
      answer: "Open the Mailboxes tab. [1]",
      citations: [
        {
          article: "1",
          title: "Mail",
          url: "https://support.brilliantdirectories.com/support/solutions/articles/1",
        },
      ],
      reason: null,
      escalation_id: null,
    };
    lookup.mockResolvedValueOnce(known);
    const supported = await create({
      ...feature,
      body: "Where is my mailbox menu?",
    });
    expect(supported.draft.body).toContain(known.answer);
    expect(supported.draft.evidence?.citations).toEqual(known.citations);
    const reply = {
      subject: "Re: Question",
      body: "A human-reviewed response.",
    };
    expect((await act(supported, "edit", reply)).status).toBe(200);
    expect(
      (
        await act(
          await create({ ...feature, body: "Please refund me." }),
          "reject",
          reply,
        )
      ).status,
    ).toBe(200);
    expect(await (await request("/analytics")).json()).toMatchObject({
      reviews: 3,
      accepted: 1,
      edited: 1,
      rejected: 1,
    });
    expect(
      ((await (await request("/feedback")).json()) as unknown[])[0],
    ).toMatchObject({
      action: "rejected",
      changes: { body: { after: reply.body } },
    });
    const details = (await (
      await request("/emails/" + supported.id)
    ).json()) as { delivery: unknown };
    expect(details.delivery).toMatchObject({ mode: "simulated", reply });
    expect(await (await request("/emails?limit=2")).json()).toHaveLength(2);
  }, 15000);
  it("requires 20 consecutive approvals plus policy, isolates categories, and revokes", async () => {
    for (let i = 0; i < 19; i++)
      expect((await act(await create(), "approve")).status).toBe(200);
    expect((await policy(true)).status).toBe(409);
    const refund = await create({
      ...feature,
      body: "Please refund this charge.",
    });
    expect((await act(refund, "approve")).status).toBe(200);
    expect(store.automation("feature_request").consecutive).toBe(19);
    expect((await act(await create(), "approve")).status).toBe(200);
    expect(store.automation("feature_request")).toMatchObject({
      eligible: true,
      active: false,
    });
    expect((await policy(true)).status).toBe(200);
    const automatic = await create();
    expect(automatic.status).toBe("auto_sent");
    expect(store.detail(automatic.id).delivery?.mode).toBe("simulated");
    expect(
      (
        await request("/automation/review/" + automatic.id, "POST", {
          passed: false,
          reviewer: "tester",
        })
      ).status,
    ).toBe(200);
    expect(store.automation("feature_request").active).toBe(false);
    const edited = await create();
    await act(edited, "edit", {
      subject: "Re: suggestion",
      body: "Rewritten reply",
    });
    expect(store.automation("feature_request").consecutive).toBe(0);
    expect((await create()).status).toBe("drafted");
    const status = (await (await request("/automation/status")).json()) as {
      audit: { event: string }[];
    };
    expect(
      status.audit.some((row: { event: string }) => row.event === "revoked"),
    ).toBe(true);
    const reopened = new Store(join(folder, "test.sqlite"));
    try {
      expect(reopened.analytics().reviews).toBe(22);
    } finally {
      reopened.close();
    }
  }, 20000);
  it("keeps prompt candidates staged until an evaluated approval", async () => {
    const candidate = (await (
      await request("/prompts/propose", "POST")
    ).json()) as { version: number };
    expect(store.active().version).toBe(1);
    const path = "/prompts/" + candidate.version + "/activate";
    const evaluation = {
      dataset: "held out",
      cases: 20,
      baseline: 0.8,
      candidate: 0.7,
    };
    expect(
      (await request(path, "POST", { approver: "tester", evaluation })).status,
    ).toBe(409);
    evaluation.candidate = 0.85;
    expect(
      (await request(path, "POST", { approver: "tester", evaluation })).status,
    ).toBe(200);
    expect(store.active().version).toBe(2);
  });
});

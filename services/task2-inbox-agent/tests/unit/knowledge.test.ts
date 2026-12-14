import { expect, it, vi } from "vitest";
import { KnowledgeClient } from "../../src/knowledge_client/client.js";

it("uses the Task 1 contract and corroborates article identity and exact quotes", async () => {
  const citation = {
    article: "123",
    url: "https://support.brilliantdirectories.com/support/solutions/articles/123-demo",
    title: "Mail",
  };
  const request = vi.fn<typeof fetch>();
  const client = new KnowledgeClient("http://127.0.0.1:8001", request);
  const evidence = {
    answer: "Open Mailboxes. [1]",
    citations: [citation],
    reason: null,
    escalation_id: null,
  };
  const article = {
    ...citation,
    id: "123",
    text: "First,\nopen settings. Open Mailboxes.",
  };
  request
    .mockResolvedValueOnce(Response.json(evidence))
    .mockResolvedValueOnce(Response.json(article));
  expect(await client.lookup("How do I open Mailboxes?")).toEqual(evidence);
  expect(String(request.mock.calls[0][0])).toBe(
    "http://127.0.0.1:8001/api/v1/chat",
  );
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
    question: "How do I open Mailboxes?",
  });
  expect(String(request.mock.calls[1][0])).toMatch(/\/articles\/123$/);
  request
    .mockResolvedValueOnce(
      Response.json({ ...evidence, answer: "Invented prices. [1]" }),
    )
    .mockResolvedValueOnce(Response.json(article));
  expect(await client.lookup("Where?")).toBeNull();
  request.mockResolvedValueOnce(
    Response.json({ ...evidence, reason: "no_matches", escalation_id: "qa" }),
  );
  expect(await client.lookup("Where?")).toBeNull();
});

import { expect, it, vi } from "vitest";
import { z } from "zod";
import { Gemini } from "../../src/agents/gemini.js";

it("requests schema-constrained JSON and rejects structurally invalid output", async () => {
  const fetcher = vi.fn<typeof fetch>();
  const fakeOutput = (value: unknown) =>
    Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
      usageMetadata: { totalTokenCount: 12 },
    });
  fetcher
    .mockResolvedValueOnce(fakeOutput({ ok: true }))
    .mockResolvedValueOnce(fakeOutput({ ok: "true" }));
  const model = new Gemini(
    "test-placeholder",
    "gemini-2.5-flash",
    fetcher,
    true,
  );
  const schema = z.strictObject({ ok: z.boolean() });
  await expect(
    model.generate("Test", { text: "Synthetic" }, schema),
  ).resolves.toEqual({ ok: true });
  const init = fetcher.mock.calls[0][1];
  expect(String(fetcher.mock.calls[0][0])).not.toContain("test-placeholder");
  expect(
    JSON.parse(String(init?.body)).generationConfig.responseJsonSchema
      .properties.ok.type,
  ).toBe("boolean");
  await expect(model.generate("Test", {}, schema)).rejects.toMatchObject({
    provider: "gemini_output",
  });
  expect(model.calls.map((c) => c.tokens)).toEqual([12, 12]);
});

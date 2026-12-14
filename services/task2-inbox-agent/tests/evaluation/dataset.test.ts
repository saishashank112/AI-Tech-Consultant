import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { z } from "zod";
import {
  Classification,
  EmailInput,
  Intent,
} from "../../src/schemas/contracts.js";

it("validates the 55 labeled emails and 20 disjoint evaluation cases", () => {
  const row = EmailInput.extend({
    id: z.string(),
    intent: Classification.shape.intent,
    priority: Classification.shape.priority,
    handling: z.enum(["knowledge", "review", "acknowledge"]),
  });
  const sample = z
    .array(row)
    .min(50)
    .parse(
      JSON.parse(
        readFileSync(
          new URL("../../data/sample_emails/emails.json", import.meta.url),
          "utf8",
        ),
      ),
    );
  const cases = z
    .array(
      z.object({
        id: z.string(),
        email: EmailInput,
        expected: row
          .pick({ intent: true, priority: true, handling: true })
          .extend({ evidence: z.string().optional() }),
      }),
    )
    .min(20)
    .parse(
      JSON.parse(
        readFileSync(new URL("./cases.json", import.meta.url), "utf8"),
      ),
    );
  expect(new Set(sample.map((r) => r.intent))).toEqual(new Set(Intent.options));
  expect(
    new Set([...sample.map((r) => r.body), ...cases.map((r) => r.email.body)])
      .size,
  ).toBe(sample.length + cases.length);
});

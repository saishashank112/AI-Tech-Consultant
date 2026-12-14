import { z } from "zod";
import { setTimeout as delay } from "node:timers/promises";

export interface Model {
  generate<T>(
    instruction: string,
    input: unknown,
    schema: z.ZodType<T>,
  ): Promise<T>;
}
export class UpstreamError extends Error {
  constructor(
    readonly provider: string,
    readonly status?: number,
  ) {
    super(provider + " unavailable");
  }
}
const output = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({
          parts: z.array(
            z.object({
              text: z.string().optional(),
              thought: z.boolean().optional(),
            }),
          ),
        }),
      }),
    )
    .min(1),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
      totalTokenCount: z.number().optional(),
    })
    .optional(),
});
export class Gemini implements Model {
  readonly calls: Array<{ status: number; tokens: number | null; ms: number }> =
    [];
  constructor(
    private readonly key: string,
    readonly model: string,
    private readonly request = fetch,
    private readonly collectMetrics = false,
  ) {
    if (!/^gemini-[a-z0-9.-]+$/.test(model))
      throw new Error("Invalid model ID");
  }
  async generate<T>(
    instruction: string,
    input: unknown,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const { $schema: _dialect, ...responseJsonSchema } = z.toJSONSchema(schema);
    for (let attempt = 0; attempt < 2; attempt++) {
      const start = performance.now();
      let response: Response;
      try {
        response = await this.request(
          "https://generativelanguage.googleapis.com/v1beta/models/" +
            this.model +
            ":generateContent",
          {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(25000),
            headers: {
              "x-goog-api-key": this.key,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: instruction }] },
              contents: [
                { role: "user", parts: [{ text: JSON.stringify(input) }] },
              ],
              generationConfig: {
                temperature: 0,
                maxOutputTokens: 2048,
                responseMimeType: "application/json",
                responseJsonSchema,
                ...(/^gemini-2\.5-flash(?:-lite)?$/.test(this.model)
                  ? { thinkingConfig: { thinkingBudget: 0 } }
                  : {}),
              },
            }),
          },
        );
      } catch {
        if (this.collectMetrics)
          this.calls.push({
            status: 0,
            tokens: null,
            ms: performance.now() - start,
          });
        if (!attempt) {
          await delay(500);
          continue;
        }
        throw new UpstreamError("gemini");
      }
      const metric = {
        status: response.status,
        tokens: null as number | null,
        ms: performance.now() - start,
      };
      if (this.collectMetrics) this.calls.push(metric);
      if (!response.ok) {
        if (!attempt && response.status >= 500) {
          await delay(750);
          continue;
        }
        throw new UpstreamError("gemini", response.status);
      }
      try {
        const result = output.parse(await response.json());
        metric.tokens = result.usageMetadata?.totalTokenCount ?? null;
        metric.ms = performance.now() - start;
        return schema.parse(
          JSON.parse(
            result.candidates[0].content.parts
              .filter((part) => !part.thought)
              .map((part) => part.text ?? "")
              .join(""),
          ),
        );
      } catch {
        throw new UpstreamError("gemini_output", response.status);
      }
    }
    throw new UpstreamError("gemini");
  }
}

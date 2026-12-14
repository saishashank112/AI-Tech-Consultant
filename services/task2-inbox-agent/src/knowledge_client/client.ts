import { z } from "zod";
import { Knowledge, type Evidence } from "../schemas/contracts.js";

const Article = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  text: z.string(),
});
const host = "support.brilliantdirectories.com";
export class KnowledgeClient {
  constructor(
    private readonly base = "http://127.0.0.1:8001",
    private readonly request = fetch,
  ) {}
  private async json(path: string, body?: unknown): Promise<unknown> {
    const response = await this.request(new URL("/api/v1/" + path, this.base), {
      redirect: "error",
      signal: AbortSignal.timeout(55_000),
      ...(body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
    });
    if (!response.ok) throw new Error("Knowledge Brain request failed");
    return response.json();
  }
  async lookup(question: string): Promise<Evidence | null> {
    const result = Knowledge.parse(
      await this.json("chat", { question: question.slice(0, 2000) }),
    );
    if (
      result.reason !== null ||
      !result.citations.length ||
      result.citations.length > 4
    )
      return null;
    const sources = await Promise.all(
      result.citations.map(async (citation) => {
        const url = new URL(citation.url);
        if (
          url.origin !== "https://" + host ||
          !url.pathname.startsWith(
            "/support/solutions/articles/" + citation.article,
          ) ||
          !/^\d+$/.test(citation.article)
        )
          throw new Error("Unsupported source");
        const source = Article.parse(
          await this.json("articles/" + encodeURIComponent(citation.article)),
        );
        if (
          source.id !== citation.article ||
          source.url !== citation.url ||
          source.title !== citation.title
        )
          throw new Error("Source mismatch");
        return source.text.replace(/\s+/g, " ");
      }),
    );
    for (const line of result.answer.split("\n")) {
      const match = /^(.+) \[(\d+)\]$/.exec(line);
      if (!match || !sources[Number(match[2]) - 1]?.includes(match[1]))
        return null;
    }
    return result;
  }
}

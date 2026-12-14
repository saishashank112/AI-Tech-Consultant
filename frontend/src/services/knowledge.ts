import { api } from "./http";
import type { Answer, Article, Health } from "../types/contracts";
const base = "/knowledge/api/v1";
export const knowledge = {
  health: async () => (await api.get<Health>(base + "/health")).data,
  chat: async (question: string, image_base64?: string) =>
    (
      await api.post<Answer>(base + "/chat", {
        question,
        ...(image_base64 ? { image_base64 } : {}),
      })
    ).data,
  article: async (id: string) =>
    (await api.get<Article>(base + "/articles/" + encodeURIComponent(id))).data,
};

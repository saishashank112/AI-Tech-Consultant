import { api } from "./http";
import type {
  Analytics,
  Automation,
  Category,
  Email,
  EmailInput,
  Feedback,
  Reply,
} from "../types/contracts";
const base = "/inbox/api/v1";
const email = (id: string) => base + "/emails/" + encodeURIComponent(id);
export const inbox = {
  list: async (limit = 25, offset = 0) =>
    (await api.get<Email[]>(base + "/emails", { params: { limit, offset } }))
      .data,
  get: async (id: string) => (await api.get<Email>(email(id))).data,
  create: async (item: EmailInput) =>
    (await api.post<Email>(base + "/emails", item)).data,
  draft: async (id: string) =>
    (await api.post<Email>(email(id) + "/draft")).data,
  approve: async (id: string, revision: number) =>
    (await api.post(email(id) + "/approve", { revision })).data,
  respond: async (
    id: string,
    method: "edit" | "reject",
    revision: number,
    reply: Reply,
  ) => (await api.post(email(id) + "/" + method, { revision, reply })).data,
  analytics: async () => (await api.get<Analytics>(base + "/analytics")).data,
  feedback: async () => (await api.get<Feedback[]>(base + "/feedback")).data,
  automation: async () =>
    (await api.get<Automation>(base + "/automation/status")).data,
  policy: async (category: string, enabled: boolean, approver: string) =>
    (
      await api.put<Category>(
        base + "/automation/policy/" + encodeURIComponent(category),
        { enabled, approver },
      )
    ).data,
  review: async (id: string, passed: boolean, reviewer: string) =>
    (
      await api.post<Category>(
        base + "/automation/review/" + encodeURIComponent(id),
        { passed, reviewer },
      )
    ).data,
};

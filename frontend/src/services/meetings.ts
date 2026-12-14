import { api } from "./http";
import type {
  Meeting,
  MeetingInput,
  Proposal,
  ProposalVersion,
  ScopeChange,
} from "../types/contracts";
const base = "/meetings/api/v1/meetings";
const meeting = (id: string) => base + "/" + encodeURIComponent(id);
export const meetings = {
  reachability: async () =>
    (await api.get<{ info: { title: string } }>("/meetings/openapi.json")).data,
  create: async (input: MeetingInput) =>
    (await api.post<{ id: string }>(base, input)).data,
  get: async (id: string) => (await api.get<Meeting>(meeting(id))).data,
  analyze: async (id: string) =>
    (await api.post<Proposal>(meeting(id) + "/analyze")).data,
  proposal: async (id: string, regenerate = false) =>
    (
      await api.post<ProposalVersion>(meeting(id) + "/proposal", null, {
        params: { regenerate },
      })
    ).data,
  version: async (id: string, version: number) =>
    (await api.get<ProposalVersion>(meeting(id) + "/proposal/" + version)).data,
  edit: async (
    id: string,
    update: {
      version: number;
      summary: string;
      assumptions: string[];
      exclusions: string[];
      note: string;
    },
  ) =>
    (await api.patch<ProposalVersion>(meeting(id) + "/proposal", update)).data,
  review: async (
    id: string,
    action: "approve" | "reject",
    version: number,
    note: string,
  ) => (await api.post(meeting(id) + "/" + action, { version, note })).data,
  follow: async (
    id: string,
    input: MeetingInput & { baseline_version: number },
  ) =>
    (await api.post<ProposalVersion>(meeting(id) + "/follow-up", input)).data,
  changes: async (id: string) =>
    (await api.get<ScopeChange>(meeting(id) + "/scope-changes")).data,
  release: async (id: string) =>
    (
      await api.get<{ version: number; markdown: string }>(
        meeting(id) + "/client-proposal",
      )
    ).data,
};

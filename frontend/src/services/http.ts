import axios from "axios";
import type { Meta } from "../types/contracts";

export const api = axios.create({
  baseURL: "/hq",
  timeout: 210_000,
  headers: { "X-HQ-Client": "dashboard" },
});
export const getMeta = async () => (await api.get<Meta>("/meta")).data;
export function explain(err: unknown) {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    if (status === 401 || status === 403)
      return "Access denied. Check the operator configuration and restart the local bridge.";
    if (status === 409)
      return "The record changed or this action is unavailable in its current state. Refresh and try again.";
    if (status === 400 || status === 413 || status === 422)
      return "The service could not accept that input. Check the fields and file size.";
    if (status === 404) return "This record or document could not be found.";
    if (status === 503)
      return "The AI provider is temporarily unavailable or has reached its quota. Try again later.";
    if (err.code === "ECONNABORTED")
      return "The request timed out. Reload the record before retrying.";
    return "The service could not be reached. Check the connection in Settings.";
  }
  return err instanceof Error ? err.message : "Something went wrong.";
}

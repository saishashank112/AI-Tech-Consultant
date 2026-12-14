import { z } from "zod";
import { fileURLToPath } from "node:url";

const settings = z.object({
  INBOX_PORT: z.coerce.number().int().min(1).max(65535).default(8002),
  INBOX_API_TOKEN: z.string().min(24),
  INBOX_DB: z
    .string()
    .min(1)
    .default(
      fileURLToPath(new URL("../../data/inbox.sqlite", import.meta.url)),
    ),
  INBOX_KB_URL: z
    .url({ protocol: /^https?$/ })
    .default("http://127.0.0.1:8001"),
  INBOX_MODEL: z
    .string()
    .regex(/^gemini-[a-z0-9.-]+$/)
    .default("gemini-2.5-flash"),
  GEMINI_API_KEY: z.string().min(1),
  INBOX_VOICE: z
    .string()
    .trim()
    .max(500)
    .default("Friendly, concise and professional"),
});
export const config = () => settings.parse(process.env);

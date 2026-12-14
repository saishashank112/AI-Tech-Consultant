import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Gemini } from "./agents/gemini.js";
import { createApp } from "./api/app.js";
import { config } from "./config/settings.js";
import { KnowledgeClient } from "./knowledge_client/client.js";
import { Store } from "./services/store.js";

try {
  const settings = config();
  mkdirSync(dirname(settings.INBOX_DB), { recursive: true });
  const store = new Store(settings.INBOX_DB);
  const app = createApp(
    store,
    new Gemini(settings.GEMINI_API_KEY, settings.INBOX_MODEL),
    new KnowledgeClient(settings.INBOX_KB_URL),
    settings.INBOX_API_TOKEN,
    settings.INBOX_VOICE,
  );
  const server = app.listen(settings.INBOX_PORT, "127.0.0.1", () =>
    console.log(
      JSON.stringify({
        event: "listening",
        port: settings.INBOX_PORT,
        delivery: "simulated",
      }),
    ),
  );
  server.on("error", () => {
    console.error(JSON.stringify({ event: "listener_failed" }));
    store.close();
    process.exitCode = 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => server.close(() => store.close()));
} catch {
  console.error(
    JSON.stringify({
      event: "startup_failed",
      hint: "Check INBOX_API_TOKEN, GEMINI_API_KEY, local port and database settings",
    }),
  );
  process.exitCode = 1;
}

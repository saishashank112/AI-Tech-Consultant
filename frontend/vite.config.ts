import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";

const root = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  const targets = {
    knowledge: env.HQ_KNOWLEDGE_URL || "http://127.0.0.1:8001",
    inbox: env.HQ_INBOX_URL || "http://127.0.0.1:8002",
    meetings: env.HQ_MEETINGS_URL || "http://127.0.0.1:8003",
  };
  const host = "127.0.0.1";
  const rules = {
    knowledge: /^\/api\/v1\/(health|chat|articles\/[a-zA-Z0-9_-]+)$/,
    inbox:
      /^\/api\/v1\/(emails(?:\/[a-zA-Z0-9_-]+(?:\/(?:draft|approve|edit|reject))?)?|analytics|feedback|automation\/(?:status|policy\/[a-zA-Z0-9_-]+|review\/[a-zA-Z0-9_-]+))$/,
    meetings:
      /^(?:\/openapi\.json|\/api\/v1\/meetings(?:\/[a-zA-Z0-9_-]+(?:\/(?:analyze|proposal(?:\/\d+)?|follow-up|scope-changes|approve|reject|client-proposal))?)?)$/,
  };
  const guard: Plugin = {
    name: "hq-local-service-bridge",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
  const middleware = (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => {
    const [path] = (req.url || "").split("?");
    if (!path.startsWith("/hq/")) return next();
    const client = req.socket.remoteAddress;
    const local = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      client || "",
    );
    const trustedHost = /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(
      req.headers.host || "",
    );
    const origin = req.headers.origin;
    const fetchSite = req.headers["sec-fetch-site"];
    const credential = req.headers["x-hq-client"];
    if (
      !local ||
      !trustedHost ||
      (origin && origin !== "http://" + req.headers.host) ||
      (fetchSite && !["same-origin", "none"].includes(fetchSite)) ||
      credential !== "dashboard"
    ) {
      res.statusCode = 403;
      res.end();
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    if (path === "/hq/meta" && req.method === "GET") {
      res.setHeader("Content-Type", "application/json");
      const safeTargets = Object.fromEntries(
        Object.entries(targets).map(([name, value]) => [
          name,
          new URL(value).origin,
        ]),
      );
      res.end(
        JSON.stringify({
          targets: safeTargets,
          models: {
            inbox: env.INBOX_MODEL || "gemini-2.5-flash",
            meetings: env.SOW_MODEL || "gemini-3.1-flash-lite",
          },
          bridge: "Local operator bridge",
        }),
      );
      return;
    }
    const match = /^\/hq\/(knowledge|inbox|meetings)(\/.*)$/.exec(path);
    if (!match || !rules[match[1] as keyof typeof rules].test(match[2])) {
      res.statusCode = 404;
      res.end();
      return;
    }
    next();
  };
  const proxy = Object.fromEntries(
    Object.entries(targets).map(([name, target]): [string, ProxyOptions] => {
      const token =
        name === "inbox"
          ? env.INBOX_API_TOKEN
          : name === "meetings"
            ? env.SOW_API_TOKEN
            : undefined;
      return [
        "/hq/" + name,
        {
          target,
          changeOrigin: true,
          timeout: 210_000,
          proxyTimeout: 210_000,
          rewrite: (path) => path.replace("/hq/" + name, ""),
          configure: (server) =>
            server.on("proxyReq", (request) => {
              request.removeHeader("authorization");
              request.removeHeader("cookie");
              request.removeHeader("x-hq-client");
              if (token) request.setHeader("Authorization", "Bearer " + token);
            }),
        },
      ];
    }),
  );
  return {
    plugins: [guard, react(), tailwindcss()],
    server: { host, port: 5173, strictPort: true, proxy },
    preview: { host, port: 4173, strictPort: true, proxy },
  };
});

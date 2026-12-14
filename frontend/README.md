# AI Tech Consultant HQ

The local operator dashboard connects Knowledge Brain, Inbox Agent and Meeting Consultant. It provides a responsive overview and dedicated pages for each workflow, evaluation and settings.

## Start the workspace

From the repository root run:

```powershell
node dev.mjs brain inbox sow frontend
```

Open [the dashboard](http://127.0.0.1:5173). First-time dependency setup is in the [repository README](../README.md). The root .env supplies INBOX_API_TOKEN, SOW_API_TOKEN and the credentials needed by the services. Keep all secrets out of VITE_* settings. Inbox delivery is simulated.

Vite supplies a same-origin loopback bridge under /hq. The bridge attaches inbox and meeting operator tokens server-side for allowlisted routes. Its metadata endpoint reports service origins and configured model names. The bridge is for trusted local operators. Hosting the built assets elsewhere requires an authenticated reverse proxy that implements the same routes and keeps tokens server-side. Keep the built-in bridge bound to loopback.

| Root environment variable | Default target |
|---|---|
| HQ_KNOWLEDGE_URL | http://127.0.0.1:8001 |
| HQ_INBOX_URL | http://127.0.0.1:8002 |
| HQ_MEETINGS_URL | http://127.0.0.1:8003 |

Settings shows the live Knowledge Brain model. For Inbox and Meetings it shows the model configured in the bridge's environment, since their APIs do not advertise the active model. Meeting reachability is checked through OpenAPI.

## Data and workflows

- Overview uses health, review analytics and the latest five inbox records. Indexed chunks come from the last benchmark artifact because the health endpoint reports indexed articles only.
- Knowledge Brain sends each chat question independently. Citations open the article inspector. Only screenshots listed by the article API are shown, using their source URLs. An abstention displays the escalation reference when the backend supplies one.
- Inbox supports intake, draft generation, approval, edit, replacement, feedback, automation policy and post-send review. Search and status filters apply to the current 25-record page.
- Meeting Consultant stores meeting references on the current device because the API has no global meeting list. The complete meeting record remains in the backend, and users can open any known ID. Drafts and version history are internal. The client download uses the backend release gate.
- AI Evaluations displays a generated snapshot of the backend reports. Run npm run snapshot:refresh from this directory after measuring again. Metrics use different denominators. Actual billing totals remain unavailable.

## Verify

```powershell
npm run typecheck
npm run build
npm run preview
```

The production preview serves the built UI at [port 4173](http://127.0.0.1:4173) and uses the same local bridge. To run the browser suite, start the three services and one frontend instance. Install Chromium with npx playwright install chromium. Run npm test, or set HQ_BASE_URL to select the local preview. Set HQ_CHROMIUM if using an existing Chromium executable.

The default browser tests check connections, desktop and mobile navigation, and live Knowledge Brain chat. Writable scenarios require HQ_SMOKE_WRITE=1 and isolated backend databases. For inbox approval and replacement, provide two fresh drafted IDs in HQ_APPROVE_EMAIL and HQ_REJECT_EMAIL. For meeting review, supply a fresh draft ID in HQ_REVIEW_MEETING. These scenarios make real backend mutations and use simulated customer material. Model quotas may affect draft preparation and chat.

### Integration verification

Strict TypeScript checking and the production build passed. Five Chromium tests passed against the production preview with all three real backends connected. They checked desktop and 390 px mobile navigation, service connections, live cited chat, transcript intake, approval gating, inbox approval and replacement, and proposal rejection, regeneration, approval and client download.

Additional browser checks used the real APIs to add an inbox message, generate and edit its draft, and submit a follow-up transcript file against an approved baseline. The follow-up returned a draft change report and the approved client download stayed gated pending a new approval. These checks used isolated inbox and meeting databases. All six routes rendered at 320, 390, 768 and 1440 px with no page-level horizontal overflow or JavaScript exceptions. The proxy rejected requests without its client header and requests with a foreign origin. The local build and metadata checks found zero matches for the configured secret values.

# AI Tech Consultant

A local consulting workspace for turning product documentation, customer emails, and meeting transcripts into cited answers, reviewable replies, and scoped proposals.

Support teams often look up the same product details across separate tools, then repeat that work when writing replies or estimating projects. Consultant HQ connects three services through one dashboard. The Inbox Agent and Meeting Consultant use the same Knowledge Brain API for evidence.

![Consultant HQ dashboard connected to all three services, with synthetic inbox activity](docs/images/consultant-hq.png)

## Architecture

```mermaid
flowchart LR
    User["Operator"] --> HQ["Consultant HQ · React"]
    HQ --> Bridge["Local Vite bridge"]
    Bridge --> KB["Knowledge Brain · FastAPI"]
    Bridge --> Inbox["Inbox Agent · Express"]
    Bridge --> SOW["Meeting Consultant · FastAPI"]
    Help["Brilliant Directories help center"] --> KB
    Inbox -->|Cited knowledge over HTTP| KB
    SOW -->|Cited knowledge over HTTP| KB
    KB --> Index["ChromaDB and SQLite"]
    Inbox --> IDB["SQLite inbox and review history"]
    SOW --> MDB["SQLite proposals and versions"]
    KB --> Gemini["Gemini API"]
    Inbox --> Gemini
    SOW --> Gemini
```

| Module | Responsibility |
|---|---|
| [Knowledge Brain](backend/task1-knowledge-brain/README.md) | Sitemap ingestion, incremental updates, MiniLM embeddings, ChromaDB retrieval, verbatim citations, and human review for unsupported questions. |
| [Inbox Agent](services/task2-inbox-agent/README.md) | Email classification and evidence-backed drafts. Operators approve, edit, or replace drafts before simulated delivery. |
| [Meeting Consultant](backend/task3-meeting-to-sow/README.md) | Agent workflow for transcript analysis, grounded feature checks, task estimates, proposals, and follow-up scope changes. Client copies require approval of the current version. |
| [Consultant HQ](frontend/README.md) | Browser workspace for chat and source inspection, inbox review, meeting proposals, evaluations, and service health. |

**Stack:** Python 3.14, FastAPI, Pydantic, HTTPX, APScheduler, MiniLM ONNX, ChromaDB, SQLite, Node.js 24, TypeScript, Express, Zod, React 19, Vite, Tailwind CSS, and Gemini. Testing uses pytest, Ruff, Vitest, and Playwright.

## Quick start

Use Python 3.14 x64, Node.js 24, npm, and [uv](https://docs.astral.sh/uv/). From the repository root on Windows:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
foreach ($service in 'task1-knowledge-brain','task3-meeting-to-sow') {
    Push-Location "backend/$service"
    uv venv --python cpython-3.14-windows-x86_64 .venv
    uv pip sync requirements.lock
    Pop-Location
}
npm.cmd --prefix services/task2-inbox-agent ci
npm.cmd --prefix frontend ci
```

Set a Gemini API key in the ignored root `.env` as `GEMINI_API_KEY`. Use independently generated random values for `KB_ADMIN_TOKEN`, `INBOX_API_TOKEN`, and `SOW_API_TOKEN`. Keep keys out of Git, browser code, and `VITE_*` variables. The local bridge attaches operator credentials on the server.

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Gemini credentials shared by the three services |
| `GEMINI_MODEL`, `INBOX_MODEL`, `SOW_MODEL` | Service-specific model choices |
| `KB_ADMIN_TOKEN` | Knowledge ingestion and expert feedback administration |
| `INBOX_API_TOKEN`, `SOW_API_TOKEN` | Bearer tokens for Inbox and Meeting APIs |
| `KB_DAILY` | Enable or disable the Knowledge Brain daily sitemap check |

Start all four components with one command:

```powershell
node dev.mjs
```

Open [Consultant HQ](http://127.0.0.1:5173/). A fresh checkout starts with an empty index because runtime data is excluded. Use the [Knowledge Brain ingestion walkthrough](backend/task1-knowledge-brain/README.md) to populate it before testing cited responses. The first embedding run may need to download the model.

## APIs

| Service | Local URL | Main routes |
|---|---|---|
| Knowledge Brain | [8001 OpenAPI UI](http://127.0.0.1:8001/docs) | `GET /api/v1/health`, `POST /api/v1/chat`, `GET /api/v1/articles/{id}`, `POST /api/v1/ingest`, `GET/POST /api/v1/feedback`. Admin calls use `X-Admin-Token`. |
| Inbox Agent | [8002](http://127.0.0.1:8002) | `GET/POST /api/v1/emails`, `GET /api/v1/emails/{id}`, `POST /api/v1/emails/{id}/{draft,approve,edit,reject}`, analytics, feedback and automation. Uses Bearer authentication. See the [Inbox API contract](services/task2-inbox-agent/README.md). |
| Meeting Consultant | [8003 OpenAPI UI](http://127.0.0.1:8003/docs) | `POST /api/v1/meetings`, `GET /api/v1/meetings/{id}`, `POST /api/v1/meetings/{id}/{analyze,proposal,follow-up,approve,reject}` and approved client download. Uses Bearer authentication. See the [meeting API contract](backend/task3-meeting-to-sow/API.md). |

## Repository map and tests

```text
backend/task1-knowledge-brain/   ingestion, retrieval, chat, evaluation
backend/task3-meeting-to-sow/    agents, estimation, proposals, review
services/task2-inbox-agent/      email intake, drafts, approvals, evaluation
frontend/                       Consultant HQ and browser tests
docs/                           implementation audits and release evidence
shared/, database/, evaluation/  reserved extension directories
dev.mjs                         one-command launcher
```

| Component | Command from its directory |
|---|---|
| Knowledge Brain and Meeting Consultant | `.\.venv\Scripts\python.exe -m pytest -q` and `uvx ruff check app tests` |
| Inbox Agent | `npm test` and `npm run typecheck` |
| Frontend | `npm run build` and `npm test` with services running. See [browser fixture setup](frontend/README.md#verify) for isolated writable tests. |

## Measured evaluation

These snapshots use separate task rubrics. They are not directly comparable.

| Workflow | Verified results |
|---|---|
| Knowledge Brain | Corpus audit recorded 1,559 articles and 11,321 chunks. Retrieval found the expected article in the top five for 17/22 questions. Strict text answer checks passed 16/22 for Gemini 2.5 Flash and 11/20 completed cases for 2.5 Flash-Lite. Later audits verified the CSV evidence fix and the five-intent signup/profile workflow. |
| Inbox Agent | The held-out baseline classified 17/20 intents with Gemini 2.5 Flash and 18/20 with Gemini 3.1 Flash-Lite. Live draft coverage was incomplete because of quota and provider errors. Improvements from actual reviewer feedback remain unmeasured. |
| Meeting Consultant | The 30-check scope audit measured 29/30 for Gemini 3.1 Flash-Lite. Gemini 2.5 Flash passed 20/21 measured checks, with nine follow-up checks blocked by quota. Both models missed a clarification check. |

See [paraphrase and citation regressions](docs/KNOWLEDGE_BRAIN_RETRIEVAL_AUDIT.md) and [scope and approval regressions](docs/MEETING_CONSULTANT_VALIDATION.md) for the run details. Actual billed costs are unavailable. Where measured, latency and direct token usage are recorded in the service evaluation artifacts.

## Review, safety, and limitations

- Knowledge answers use indexed source quotes and reject invalid source references. Missing evidence can trigger human review. Completing a profile does not establish public visibility or a site's approval settings.
- Inbox delivery is **simulated**. Automation requires 20 consecutive unchanged human approvals for a category plus an explicit operator policy. Failed review revokes the policy.
- Meetings keep prior versions. Inconsistent scope drafts and unapproved versions cannot be released to the client endpoint. Hour ranges are planning estimates and lack historical calibration.
- **Assignment deviation:** Live workflows use Gemini. The assignment requires Claude to be central. Knowledge Brain has an optional Claude adapter, but live Claude use and comparisons have not been verified.
- The sample role-play transcripts are scripted simulations. There are no verified recordings of real role-play meetings in this repository. The initial release has no verified four-day development history.
- The Vite bridge is for trusted loopback use. For remote deployment, put the services behind an authenticated gateway with individual authorization and secure token storage.

**Next steps:** Validate Claude-centered workflows, expand matched-case evaluations with billed costs and human grading, measure feedback-derived improvements, and validate estimates and approvals on recorded role-play meetings.

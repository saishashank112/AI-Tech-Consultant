# Task 2 · AI Inbox Agent

The inbox accepts customer messages, classifies requests with Gemini, and uses the existing Knowledge Brain to ground product replies. SQLite stores intake, drafts, final replies, prompt versions, simulated delivery and the automation audit trail.

## Run locally

Use Node.js 24. From the repository root, run `node dev.mjs brain inbox`. Inbox listens on [127.0.0.1 port 8002](http://127.0.0.1:8002) and Knowledge Brain defaults to port 8001. Each process can also be started separately with the root launcher.

Set `GEMINI_API_KEY` and a random `INBOX_API_TOKEN` of at least 24 characters in the ignored root `.env`. All inbox endpoints require `Authorization: Bearer <INBOX_API_TOKEN>`. Keep this token on a trusted server or local API client. A future browser app should use an authenticated server-side proxy. The shared token currently grants all inbox permissions. Reviewer names are operator-supplied labels because the current service has no individual accounts.

Optional settings include `INBOX_PORT` (8002), `INBOX_KB_URL` (http://127.0.0.1:8001), `INBOX_MODEL` (gemini-2.5-flash), `INBOX_VOICE` (friendly, concise and professional), and `INBOX_DB` (data/inbox.sqlite). SQLite is built into Node 24 and can emit an experimental-feature warning. Provider requests send the email subject and body to Gemini. The sender address is stored locally and omitted from those requests. Keep live email content and database backups private.

## HTTP contract

The base path is `/api/v1`. Send JSON with `Content-Type: application/json`. List and audit endpoints accept `limit` (1–100, default 25) and `offset` (default 0). Error responses use an `error` code. Expect 400 for invalid JSON, 401 for missing or invalid credentials, 404 for missing records, 409 for stale revisions or disallowed transitions, 413 for large input, 422 for validation errors and 503 when Gemini fails. A failed generation leaves the prior email state intact so the operator can retry.

| Method and path | Request and response |
|---|---|
| POST /emails | `{from, subject, body}`. Returns 201 and a received email with an ID. The dataset is a separate fixture. |
| GET /emails | Returns email records, newest first. |
| GET /emails/{id} | Returns the email, state, revision, draft and simulated delivery details after finalization. |
| POST /emails/{id}/draft | Generates a draft for an open email and returns its new revision. Eligible and enabled feature acknowledgments can finalize the email during this call. |
| POST /emails/{id}/approve | `{revision}`. Accepts exactly the stored draft. |
| POST /emails/{id}/edit | `{revision, reply: {subject, body}}`. Records an edited reply. |
| POST /emails/{id}/reject | Same input as edit. Records the rejection and sends the replacement to the simulator. |
| GET /analytics | Human review counts, acceptance and edit rates, category and prompt breakdowns, and correction counts. |
| GET /feedback | Audit records with the original email, draft, final reply, changed fields and timestamp. |
| GET /automation/status | Category streak, eligibility, activation, policy and paginated audit events. |
| PUT /automation/policy/{category} | `{enabled, approver}`. Enables a supported category only after it qualifies, or disables it on demand. |
| POST /automation/review/{id} | `{passed, reviewer}`. Reviews a simulated auto-send; a failure disables and resets the category. |
| GET /prompts | Baseline, candidate and approved versions. |
| POST /prompts/propose | Creates a staged candidate from recurring edit and rejection patterns. |
| POST /prompts/{version}/activate | `{approver, evaluation:{dataset, baseline, candidate, cases}}`. The operator attests to the held-out evaluation and explicitly approves the candidate. Scores are rates from 0 to 1, with at least 20 cases and a candidate score at least as high as baseline. |

Draft fields include `subject`, `body`, `classification` (intent, priority, sentiment, request, missing, product and uncertain), `evidence` (answer, citations, reason and escalation ID from Task 1), `reviewReason`, `promptVersion` and `automatedCandidate`. A non-null `reviewReason` routes to a human. States are `received`, `drafted`, `approved`, `edited`, `rejected` and `auto_sent`. The last four are final. Use the latest draft revision for any review. Finalization, feedback, policy revocation and simulated delivery writes use SQLite transactions.

## Grounding and delivery

The inbox calls Task 1's `POST /chat` with the extracted product question. It checks each citation against `GET /articles/{article_id}` and confirms the cited quote occurs in the source. Gemini selects the reply structure and tone. Application templates supply the final wording and insert verified product quotations verbatim. The voice setting influences the tone variant. Missing evidence, failed retrieval, sensitive categories and uncertain classification route to human review. Correct source quotations can still omit context, so product drafts require review.

Only feature acknowledgments can auto-send, and delivery always writes to the local simulated outbox. Human approval counts after a final approve action on the current revision. The stored subject and body must match the approved reply, with only CRLF-to-LF normalization. Editing and rejection reset the streak. Drafts, automated sends and approvals from other categories or prompt versions never contribute.

After 20 consecutive approvals within the same category and prompt version, a human still has to activate the policy. The message must pass the narrow feature-suggestion pattern, contain no flagged sensitive terms, have low priority and no detected uncertainty, and produce the fixed acknowledgment. The service immediately revokes and resets the policy on an unsafe candidate, a human edit or rejection, or a failed review of an automatic send. A prompt version change requires a fresh approval streak and policy. No provider adapter sends real mail.

## Evaluation and learning

The fixture holds 55 customer emails across 11 categories. Twenty additional examples use separate messages and include expected routing, intent and priority. From this directory run `npm run typecheck` and `npm test`. Use the following command to run live evaluation while Knowledge Brain is running. It sends synthetic examples to Gemini and can consume quota.

```powershell
node --env-file-if-exists=../../.env --import tsx tests/evaluation/run.ts
```

Set `INBOX_EVAL_MODEL` to select one Gemini model and write a model-specific results file. Set `INBOX_EVAL_CANDIDATE_VERSION` to compare the current stored prompt with a staged candidate from the local inbox database. To activate a prompt, review the held-out results and submit the report identifier and scores through the approval endpoint. This is an operator attestation, and the endpoint does not independently attest that a report is authentic. The live classification benchmark uses batch prompts, while ordinary drafts classify one message at a time.

| Live model | Baseline → candidate intent | Baseline → candidate priority |
|---|---:|---:|
| Gemini 2.5 Flash | 17/20 → 17/20 | 19/20 → 20/20 |
| Gemini 3.1 Flash-Lite | 18/20 → 17/20 | 19/20 → 19/20 |

The comparison used the initial candidate guidance, since the new inbox has no real operator feedback history. The candidate lost an intent on 3.1 Flash-Lite and remains inactive. Gemini 2.5 Flash-Lite returned 429 before classification.

In the original Flash pipeline run, one of five attempted cases produced a draft with the expected evidence and a verified citation in 2.37 seconds. Other attempts encountered provider 503, invalid output or 429. After adding schema-constrained output, 3.1 Flash-Lite completed seven of eight attempts before 429. Five drafts routed as expected, included an expected evidence keyword and passed source verification. The other two escalated because Knowledge Brain abstained. Median latency for the seven completed drafts was 3.16 seconds. The successful draft citations were verified at runtime. The keyword rubric is a limited check of draft usefulness. The quota stopped both runs before the live sensitive-request and feature-acknowledgment cases. Automated tests exercise those checks with isolated fixtures.

Direct inbox Gemini calls recorded 4,617 tokens in the original run and 5,868 in the schema-constrained run. Knowledge Brain calls can use additional model tokens. Actual charges and real human edit or acceptance rates are unmeasured. Simulated workflow tests are excluded from the live results.

[Held-out cases](tests/evaluation/cases.json) · [Flash results](tests/evaluation/results.json) · [3.1 Flash-Lite results](tests/evaluation/results-gemini-3.1-flash-lite.json)

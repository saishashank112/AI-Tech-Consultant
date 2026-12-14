# Task 3 · Meeting to Scope of Work

This service produces structured requirements, grounded product recommendations, effort ranges, a scope of work and a client proposal from a text transcript. Follow-up meetings compare against an approved scope and produce a new draft and a separate change report.

## Run locally

From the repository root, run `node dev.mjs brain sow`. Knowledge Brain listens on port 8001 and the meeting service on port 8003. Windows setup uses the existing service virtual environment and pinned lockfile. From this directory, use `uv pip sync requirements.lock` after creating or activating that environment if dependencies are missing.

Set `GEMINI_API_KEY` and `SOW_API_TOKEN` in the ignored root `.env`. All meeting routes require the bearer token. `SOW_MODEL` defaults to `gemini-3.1-flash-lite`, `SOW_KB_URL` to `http://127.0.0.1:8001`, and `SOW_DB` to `data/processed/sow.sqlite`. `SOW_CHUNK_CHARS` defaults to 8500 and `SOW_OVERLAP_TURNS` to 2. One SQLite database contains the original transcript, follow-ups, versioned drafts and review audit. Keep it private. The token represents a trusted operator and is shared across review actions. There are no individual identities or client accounts.

## Workflow

1. The requirement analyst preprocesses text into numbered speaker turns and extracts items from overlapping windows. Gemini returns goals, functional and non-functional requirements, questions and constraints. Every quote is checked against its turn before consolidation. Repeated normalized descriptions share a requirement ID and retain evidence references. Paraphrases may remain separate. Follow-up evidence carries its transcript reference.
2. The knowledge consultant asks Task 1 about product capabilities with bounded concurrency, calls article lookup for each returned source and checks exact quotations. It can recommend an existing feature, configuration, explicitly requested custom work or discovery. Broad quality requirements, permission boundaries and compound review workflows require discovery. A failed lookup or weak evidence leaves feasibility unresolved.
3. The estimation engineer applies documented ranges by task type and complexity, models acceptance tasks as dependent on implementation, and totals low and high person-hours. Unresolved implementations receive discovery estimates only. The ranges have no historical calibration. Vendor fees and delivery commitments are excluded.
4. The proposal writer assembles validated records into JSON and Markdown. An operator may review, revise presentation text, regenerate, approve or reject. The dedicated client copy endpoint releases only the current approved version. Internal drafts are labeled. The service has no outbound delivery.
5. The change analyst reconciles a follow-up with the latest approved version. Omitted items stay in scope. Only a supported explicit removal deletes work from the revised scope. Unchanged details can refer to a modified requirement and are retained. Removed and out-of-scope items add zero hours. Added items carry their new planning range, and modified items receive a positive-delta range with a small rework allowance. Revised total effort and additional hours are separate planning figures.

Inputs may contain sensitive information. Transcript text reaches Gemini and extracted capability queries reach Knowledge Brain. Operators should use only transcripts they are authorized to process. Speaker parsing uses supplied labels and does not perform diarization or audio transcription. A live provider error leaves the existing review state intact. Human review is required for semantics, acceptance criteria and estimate quality even when structural checks pass.

## Verification

From the service directory run:

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m tests.evaluation.run
```

The live evaluation uses three simulated roles and one follow-up. It sends public test data to configured providers and can consume quota. `--resume` retries unsuccessful scenarios. `--model` selects a provider model. `--refresh` reruns one scenario with `--resume`. `SOW_EVAL_REPORT` selects the report filename. Each run records latency, rubric outcomes, model failures and direct Gemini tokens. The Knowledge Brain provider calls may use additional tokens. Billing totals and independent human scoring are unavailable.

- [API contract and review states](API.md)
- [Simulated scripts and recording notes](data/transcripts/ROLE_PLAY.md)
- [Evaluation cases](tests/evaluation/cases.json)
- [Live evaluation report](tests/evaluation/results.json)


## Results on 13 December 2026

The final suite passed 9 automated tests. It covers all five agents, exact evidence validation, multi-window transcript coverage, SQLite persistence across restart, proposal revisions, a full simulated follow-up and approval enforcement. Ruff and Python compilation passed. The root launcher smoke test received HTTP 401 for a missing token, 201 for meeting creation, 200 for detail and 409 for an unapproved client proposal. Live Knowledge Brain reported 1,559 indexed articles.

| Scenario | Gemini 3.1 Flash-Lite | Gemini 2.5 Flash |
|---|---:|---:|
| Marketplace | 9/9, 11.50 s | 9/9, 6.54 s |
| Association | 7/7, 10.77 s | 7/7, 9.10 s |
| Tutoring and CRM | 7/7, 4.93 s | 7/7, 6.36 s |
| Marketplace follow-up | 5/5, 8.73 s | HTTP 429 after 4.34 s |

The rubric checks expected requirements, gaps, constraints and exclusions against the scenario text. It also checks source-backed CSV capability, estimate and document invariants, and follow-up actions. These 28 checks reuse four scenarios and are a narrow validation of coverage. Exact citations do not establish complete product support. No independent consultant rated the quality and actual engineering effort remains unknown.

Flash-Lite groundings in the final run included category and member CSV imports. The initial evaluation surfaced incomplete quotes for mobile behavior, role restrictions and the form-to-inbox workflow. The hardened workflow routed such items to discovery. In the follow-up, the default model found the new export, added insurance to the existing application requirement, removed mobile work and carried the excluded map forward. Its incremental planning allowance was 5–12 person-hours. The revised overall estimate was 9–19 person-hours.

The final report recorded 7,131 direct Gemini tokens for Flash-Lite and 4,434 for Flash, including incomplete requests where usage was returned. The API did not supply billed charges. The two live reports preserve the earlier provider, evidence and change-reference failures and the final comparison. Approval behavior was verified in integration tests and is outside the model score.

- [Final live results](tests/evaluation/results-hardened.json)
- [Initial and retry results](tests/evaluation/results.json)
- [Local generated example documents](data/outputs)

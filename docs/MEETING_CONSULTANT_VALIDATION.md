# Meeting Consultant scope integrity validation

## Incident and root cause

The stored Business Directory Website draft v1 included R002 through R006 under implementation work. R002 (registration) and R005 (business reviews) were also excluded pending discovery. The Knowledge Consultant correctly assessed both as unsupported. The estimator assigned each a discovery task of 2–4 person-hours. The proposal writer built its Included work list from transcript flags alone and built exclusions from a separate knowledge status list.

The same stored proposal had R003 (business profiles), R004 (category search) and R006 (admin dashboard) marked existing. R007 (payment integration) was already present as an explicit launch exclusion. The preserved original estimate was 8–16 person-hours.

## Fix

The estimator and proposal writer now use one mapping from requirement and knowledge status to work mode. Existing capabilities receive verification, configuration receives configuration and verification, explicit new development receives implementation and verification, and unsupported requirements receive discovery only. Excluded items and business objectives receive no implementation estimate. Discovery appears separately on the scope document. Open questions remain a separate list.

Proposal creation checks that every task belongs to a known requirement, uses an allowed task type, and has resolvable earlier dependencies. Estimated low and high totals must each match the sum of the task ranges. Approval and client release reject inconsistent revisions. The original version remains readable with an integrity warning. Regeneration creates a new reviewable draft. The browser displays the warning and hides approval for inconsistent versions.

A follow-up that brings back a previously excluded item records an addition and preserves the original requirement ID. Omitted baseline requirements stay in scope with their previous assessment.

## End-to-end result

Both live runs used read-only SQLite backups of the same original meeting, the same follow-up text and the live Knowledge Brain. The source record was left intact. No real client email was sent.

- Original v1 could neither be delivered nor approved. Regeneration created v2. R003, R004 and R006 were the only implementation-scope entries. R002 and R005 stayed discovery-only. The total remained 8–16 hours.
- A successful approval of v2 released exactly v2. Flash-Lite then created v3 as a draft. The change report records payment as an addition using R007, reviews as a removal using R005, and CSV export as an addition using R008. Registration, profiles, search and admin records remained unchanged.
- Payment implementation is still unverified and stays discovery-only. The revised estimate was 11–22 person-hours. The change report shows a 5–10 hour allowance for added work. The net increase is 3–6 hours because the original 2–4 hour reviews discovery task was removed from the revised plan. Removed work has no negative allowance in the change report.
- While v3 was a draft, the release endpoint returned 409 and attempting to approve v2 again returned 409. Version lineage was v1 → v2 → v3.

## Evaluation

Thirty scored checks use identical criteria for the two model runs. They cover extraction and missing information, grounded and unsupported features, arithmetic, scope integrity, approval controls and changes. Some checks test deterministic system behavior and are included as workflow checks, so the totals are not model accuracy percentages.

| Model | Passed | Failed | Unmeasured | Initial analysis | Follow-up |
|---|---:|---:|---:|---:|---|
| Gemini 3.1 Flash-Lite | 29 | 1 | 0 | 7.73 s | HTTP 201 in 6.77 s |
| Gemini 2.5 Flash | 20 | 1 | 9 | 6.50 s | HTTP 429 from Gemini, surfaced as HTTP 503 in 0.20 s |

Neither model surfaced a clarification question in its initial pass. Flash split category search into a separate item from service search, while Flash-Lite consolidated them. The Flash follow-up quota failure left v2 approved and created no new version. The nine follow-up checks were unmeasured.

Run the regression suite from the Task 3 directory with `python -m pytest -q` using the service virtual environment. The scored output is in [scope_integrity_results.json](../backend/task3-meeting-to-sow/tests/evaluation/scope_integrity_results.json). The rubric is in [scope_integrity.py](../backend/task3-meeting-to-sow/tests/evaluation/scope_integrity.py). The raw request results are kept in the ignored service data/outputs/scope-audit.json.

## Remaining limitations

These checks use one real stored project and an isolated rerun, so they do not establish broad model accuracy. An analyst should still review open questions, evidence coverage and effort ranges. Estimates are planning allowances and have no historical calibration. The original draft remains in the version history and must be regenerated before it can be approved or delivered.
Final verification passed 15 Task 3 tests, Ruff, and the frontend TypeScript and production build. Chromium showed the warning and Regenerate preview control on the original v1 and hid approval. Presentation edits naming included requirement IDs or matching included requirement titles are rejected. Paraphrased free-text exclusions still require human review.

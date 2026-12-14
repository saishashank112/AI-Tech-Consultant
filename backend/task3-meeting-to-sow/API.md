# Meeting to Scope of Work API

Base URL `http://127.0.0.1:8003/api/v1/meetings`. Use JSON and send `Authorization: Bearer <SOW_API_TOKEN>`. The OpenAPI document is served under `/openapi.json` and interactive documentation under `/docs`.

| Request | Body and behavior |
|---|---|
| POST / | Use the base URL without a trailing slash. Send `{title, transcript, source}`. Source can be `simulated` or `provided_transcript`. Returns 201 and an ID. |
| POST /{id}/analyze | Extracts requirements, checks product evidence and creates estimates. Returns structured analysis, estimated tasks and scope. Can rerun before the first draft is created. |
| GET /{id} | Original transcript and analysis, version metadata, follow-up transcripts and audit events. |
| POST /{id}/proposal | Creates the first proposal draft from saved analysis. `?regenerate=true` creates a new draft from the latest unapproved structured scope, discarding presentation edits. |
| GET /{id}/proposal/{version} | Internal version preview with JSON and a `markdown` map containing scope, estimates, client proposal and, where available, the change report. |
| PATCH /{id}/proposal | Send `{version, summary, assumptions, exclusions, note}` for the current draft. Creates a new version. Supplied exclusions are appended to existing exclusions. |
| POST /{id}/follow-up | Send `{title, transcript, source, baseline_version}`. The baseline must be the latest approved version. Returns 201 with a new draft, the updated scope and change report. |
| GET /{id}/scope-changes | Returns the latest version's structured scope change report. Returns 404 before a follow-up report exists. |
| POST /{id}/approve | Send `{version, note}`. Only the latest draft can be approved. |
| POST /{id}/reject | Same body as approve. Marks the latest draft rejected. Regenerate it before review resumes. |
| GET /{id}/client-proposal | Returns the approved proposal and client Markdown if the latest version is approved. Returns 409 while a new version is pending or rejected. |

The transcript limit is 100,000 characters. An analysis or follow-up request runs synchronously from the caller's perspective, using async provider requests inside. Use a timeout that allows for multiple calls on long meetings. Handle 401 for authentication, 404 for missing records, 409 for stale versions or invalid transitions, 422 for malformed input and 503 for provider or evidence-validation failures. Do not depend on a specific Gemini response time.

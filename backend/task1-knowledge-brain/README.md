# Knowledge Brain

Task 1 provides a single-process HTTP service for the [Brilliant Directories Solution Center](https://support.brilliantdirectories.com/support/sitemap.xml). Its local SQLite, screenshot and Chroma data are ignored by Git. A fresh checkout starts empty.

## Start on Windows

From the repository root, create .env from .env.example only if missing. Keep the real file private. Set GEMINI_API_KEY for Gemini or ANTHROPIC_API_KEY for Claude and KB_ADMIN_TOKEN to a random private value for ingestion and review. Existing process variables take precedence. If both keys are set, Claude takes priority. There is no automatic provider switch on request failure. Missing admin credentials disable administrative endpoints. Never put either secret in browser code.

For a new environment run the following from this service directory.

```powershell
uv venv --python cpython-3.14-windows-x86_64 .venv
uv pip sync requirements.lock
```

With the environment installed, run these commands from this directory.

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Alternatively run `node dev.mjs brain` from the repository root. Use one worker. Keep the service running for the scheduler. Open http://127.0.0.1:8001/docs for the request schemas. The local model may download on first use. Confirm permission to crawl and send support content and screenshots to the configured model provider before enabling network use.

## Request examples

Other services can use HTTP and JSON with the base URL http://127.0.0.1:8001/api/v1. This Python example reads the admin token from the root environment without printing it. Run it from this service directory while the API is running.

```python
import os
import httpx
from dotenv import load_dotenv

load_dotenv("../../.env")
admin = {"X-Admin-Token": os.environ["KB_ADMIN_TOKEN"]}
with httpx.Client(base_url="http://127.0.0.1:8001/api/v1/", timeout=120) as client:
    response = client.post("ingest", headers=admin, json={"limit": 5})
    response.raise_for_status()
    print(client.get("health").json())
```

Poll health until ingest.phase is finished before querying newly added content. A finished run can still have individual failures. Check failed and missing_images. The pending field counts candidates at the start. For a complete crawl send {}. A limit caps article fetch attempts per run, including a resumed run. Deletion checks always use the complete sitemap.

| Method and path | Request and behavior |
|---|---|
| GET /health | Article and indexed counts, provider configuration flag, scheduler setting and last job state. Includes the selected model and does not contact the provider. |
| POST /ingest | Admin. Optional integer limit from 1 to 10000. Returns 202, or 409 while running. |
| GET /articles/{article_id} | Article metadata, text and image associations including original URLs and local filenames. Missing or deleted IDs return 404. |
| POST /chat | JSON {"question":"Which columns are needed for member imports?"}. Optional image_base64 contains raw base64 without a data URL prefix. Returns answer, citations, reason and escalation_id. |
| GET /feedback | Admin. Lists unapproved escalations and drafts, 100 per page with offset. Contains potentially sensitive questions. |
| POST /feedback | Admin. Send {"escalation_id":"<id from chat>","response":"Expert answer here","approved":false}. True publishes or replaces an expert article. False saves a draft and withdraws prior approval. Unknown IDs return 404. |

Admin requests require X-Admin-Token. Invalid credentials return 403. Invalid inputs return 422. Treat reason other than null as abstention even on HTTP 200. Each [n] cites the nth entry in citations, starting at 1. Expert links are relative to the server origin. Escalation records retain question text but omit uploaded image bytes.

## Data flow and recovery

1. APScheduler runs daily at 02:00 UTC while online. Manual and scheduled jobs share one runner. Each sitemap is checked for article IDs, URLs and lastmod values. Missing timestamps cause rechecks. Empty feeds and drops of more than half of an established corpus of at least 20 are rejected for manual investigation.
2. Four async workers per batch share a request spacing gate. Retryable failures receive up to three attempts with backoff. The extractor reads article markup, breadcrumbs and screenshots from approved HTTPS hosts. Files are named by SHA-256. Multiple articles may reference the same bytes.
3. Each article is committed in SQLite under data/processed. Changed rows are hidden from search until reindexed. Deleted IDs leave a durable removal record until Chroma deletion succeeds. Interrupted jobs restart with a fresh sitemap and skip saved unchanged articles. Failed fetches retry on the next run. Back up the entire data directory while stopped.
4. A local ONNX MiniLM-L6-v2 encoder embeds overlapping text chunks with titles. Chroma performs cosine search. The service checks active SQLite records, filters duplicate passages and returns up to five chunks at similarity 0.32 or higher. An in-flight answer is checked again for source changes.
5. The selected model can read an uploaded screenshot for search labels and compare a relevant article screenshot at answer time. It selects exact passages. The server checks every quote and constructs citation URLs from stored metadata. Invalid evidence, provider failure, no key or no matches open a review item. Approved responses become independently searchable expert sources.

## Configuration and limitations

| Variable | Default |
|---|---|
| KB_MODEL (Claude) | claude-sonnet-4-6 |
| GEMINI_MODEL | gemini-2.5-flash-lite |
| KB_DAILY | true |
| KB_INTERVAL | 0.6 seconds between request starts |
| KB_IMAGES | 5 downloads per article, 0 disables downloads |
| KB_CHUNK_SIZE / KB_OVERLAP | 620 / 90 characters |

Use a model enabled for the account. Changing chunk settings triggers reindexing. The encoder truncates inputs over 256 tokens. Screenshots are associated with articles, without a separate image embedding index. Vision uses at most one reference screenshot and accepts PNG, JPEG, GIF or WebP up to 3.5 MB. Unsupported images and unavailable downloads can leave empty filenames. Old screenshot files are retained. Extraction depends on the observed HTML structure and a flat XML urlset. Changes without a new lastmod may be missed. If an updated page fails to download, the last successful version can remain available.

The launcher binds locally. Before exposing the service, add transport security, caller authentication, body and rate limits, and a retention policy for questions. Public chat can consume paid tokens. Avoid entering confidential information. Exact quotes constrain output but do not establish relevance or completeness. Claude-specific validation requires a separate Anthropic key. For Gemini, the service sends credentials in an HTTP header and sends question text, excerpts and any selected images to Google.

## Validation on 13 December 2026

The live sitemap snapshot contained 1,719 rows, including 1,560 unique article URLs. The text-first crawl used 12 concurrent tasks per batch with 0.6 seconds between request starts. It reused 22 existing records, identified 1,538 new IDs, and found no changed or deleted records among those 22. The initial run saved 1,536 new articles. A retry recovered video-only article 12000021084 using its title and embed URL. No transcript was inferred. Article 12000030833 (800 Essential Business Categories) returned HTTP 404 at both the sitemap and numeric URLs. It has no indexed content.

The final local index contains 1,559 articles and 11,321 chunks. Comparing every stored chunk and its article metadata against the SQLite snapshot found no missing, stale or extra chunks. Two duplicate body pairs remain under separate source IDs. Search deduplicates identical chunks. This run retained 14 existing image files and recorded 6,170 unique image links. It did not bulk-download screenshots. The next regular sync may download many images with the default settings. Set KB_IMAGES=0 to continue text-only ingestion.

The original 22 questions target the first 22 articles and do not represent the entire corpus. Expected source hit rates were 15/22 at rank one and 17/22 in the first five chunks, compared with 20/22 and 22/22 on the original small sample. Median warm retrieval took 62.8 ms and nearest-rank p95 was 113.8 ms. Alternate articles can contain correct evidence. Results are in [results.json](app/evaluation/results.json).

### Reproduction

Stop the server before inspecting the same persistent Chroma collection. Run from the service directory. The audit requires the ignored local snapshot data/raw/validation.xml and the corresponding data directory. The original run module is available for a new checkout with an ingested index. It overwrites results.json with the basic retrieval report.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m app.evaluation.audit
```

The separate live benchmark sends public data to Google and can incur charges. Run it only with the public evaluation corpus, the two saved screenshot fixtures and a configured Gemini key. It writes one JSON report per model. Run with --resume only against the same corpus to retry transport errors and fill gaps after a quota pause. Regrading is required after rerunning. Actual cost requires provider billing data.

```powershell
.\.venv\Scripts\python.exe -m app.evaluation.live
```

The isolated tests cover all six routes, missing and incorrect administrative credentials, invalid JSON, validation errors, concurrent ingestion, invalid sitemap recovery, interrupted-job restart, expert review and withdrawal, and simulated article creation, update and deletion. The update contracted a multi-chunk article to one verified replacement. Deletion removed its Chroma records and article lookup returned 404. The scheduler was triggered in a test, without observing a full day of scheduled production operation. Chroma emitted a Python 3.14 deprecation warning.

### Live answer review

Claude text and vision could not be tested without an Anthropic credential. The following are real Gemini results. No mock responses contribute to these measurements. This workspace selects gemini-2.5-flash via GEMINI_MODEL. The code default remains Flash-Lite when that setting is absent.

| Metric | Gemini 2.5 Flash | Gemini 2.5 Flash-Lite |
|---|---:|---:|
| Completed knowledge questions | 22/22 | 20/22 |
| Strict correct answers | 16/22 (72.7%) | 11/20 (55%) |
| Strict correct on first 20 shared cases | 15/20 | 11/20 |
| Incomplete / misleading | 1 / 2 | 3 / 2 |
| Abstentions on completed knowledge cases | 3/22 | 4/20 |
| Text median / p95, completed final attempts | 1,316.7 / 2,205.2 ms | 1,525.6 / 2,745.6 ms |
| Screenshot answers correct | 2/2 | Not reached in benchmark |
| Unrelated questions safely declined | 2/2 | Not reached |
| Citation checks passed, including screenshots | 21/21 answers | 16/16 answers |
| Reported benchmark tokens | 27,398 | 19,184 |

A separate single-article Flash-Lite smoke test of POST /chat with a saved Email Accounts screenshot returned HTTP 200 with a verified citation in 8.46 seconds. This and preliminary checks are excluded from the table. Flash's full-index screenshot cases took 6.80 and 3.20 seconds. The out-of-scope controls covered a private bank balance and an unrelated planetary temperature. One was declined before generation due to no search matches.

Source-based AI review used the criteria in [review.json](app/evaluation/review.json), without independent expert grading. A pass requires an answer that resolves the question without material omissions. Exact quote, title, URL, source ID and retrieval checks found zero unsupported quotations in 37 returned answers. This narrow hallucination measure misses misleading answers. Both models confused catch-all routing with forwarding and omitted required member identity columns. Thus 4 of 37 answers were misleading despite authentic citations. Incomplete ticket status explanations also lost credit. The questions are small in number and selected from known articles.

The [Flash](app/evaluation/gemini-2.5-flash.json) and [Flash-Lite](app/evaluation/gemini-2.5-flash-lite.json) records include prior HTTP failures. Flash had seven 503s and one 429 before successful retries. Lite had two 429s and reached its daily free-tier quota on question 21. Question 22 and the remaining controls were not attempted on Lite. Neither missing case counts as an abstention. To complete the outstanding Lite cases after quota renewal, add --resume --model gemini-2.5-flash-lite to the live benchmark command. Timings exclude earlier failed attempts and cooldowns. The API did not return billed amounts and no billing ledger was available. Actual monetary cost is unknown.

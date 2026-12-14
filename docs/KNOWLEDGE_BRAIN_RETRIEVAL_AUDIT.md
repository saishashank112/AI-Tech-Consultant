# Knowledge Brain retrieval audit

Two manual QA questions were reproduced independently against the running API on port 8001. Registration returned HTTP 200 with insufficient_evidence and a human review reference. The self-service listing question returned HTTP 200 and cited Instant Business Data, despite the question asking how businesses create their own listings.

## Corpus examination

The complete stored collection of 1,559 articles was scanned by title and body. Broad keyword matches overlapped: 426 registration/signup records, 704 membership/dashboard records and 18 listing-related records. The matching rows had indexing markers. For the relevant sources below, actual Chroma chunk IDs and content were also inspected.

| Article | What the evidence supports |
|---|---|
| [12000068749 — Guide 5. How to Edit Public Pricing Page](https://support.brilliantdirectories.com/support/solutions/articles/12000068749-guide-5-how-to-edit-public-pricing-page-the-join-page-) | Default Join page and main-menu entry. Chunk :1 contains the public path. |
| [12000048891 — Membership Plans, Sign Ups & Upgrades](https://support.brilliantdirectories.com/support/solutions/articles/12000048891-finance-membership-plans-sign-ups-upgrades) | Public signup and membership plan forms. Availability and account status depend on plan settings. |
| [5000673889 — Signing Up As A Member](https://support.brilliantdirectories.com/support/solutions/articles/5000673889-signing-up-as-a-member) | Indexed paid-checkout test walkthrough. The $1 steps describe a test and should not be presented as a normal registration fee. |
| [12000075702 — Express Member Registration](https://support.brilliantdirectories.com/support/solutions/articles/12000075702-express-member-registration) | Optional registration from the login popup when enabled. |
| [12000090343 — How to Complete a Profile as a Member](https://support.brilliantdirectories.com/support/solutions/articles/12000090343-how-to-complete-a-profile-as-a-member) | Members complete profiles after signup. Chunk :0 documents Individual or Company/Organization listing type and categories. Later chunks cover contact and company details. |
| [12000086978 — Company vs. Individual Profiles](https://support.brilliantdirectories.com/support/solutions/articles/12000086978-what-are-listing-types-and-the-differences-between-company-vs-individual-profiles) | Company listing type and display settings. |
| [12000100253 — Instant Business Data](https://support.brilliantdirectories.com/support/solutions/articles/12000100253-instant-business-data) | Searches and imports business records. This evidence does not establish self-service. |

## Before and after retrieval

| Question | Before, original query top ranks | After, routed context order |
|---|---|---|
| Registration | Support Team :0 0.5997; Posting Content :0 0.5958; API Endpoints :0 0.5776. The public signup articles were outside the inspected top eight. | Join page :1 0.4878; signup settings :2 0.5872; Join page :0 0.4832; signup settings :12 0.5699; Join page :4 0.4267. |
| Self-service listing | Instant Business Data :24 0.6322, :21 0.6218 and :25 0.6104. Claimable Business Listings was fourth. The member profile guide was outside the inspected top eight. | Member profile :0 0.7287; listing types :0 0.4560; member profile :6 0.5970; listing types :4 0.4421; member profile :3 0.5463. |
| Explicit Instant Business Data import | Control path | Same ordinary retrieval, with Instant Business Data :2 ranking first at 0.7736. |

Scores are cosine similarities against each retrieval query, so scores before and after query rewriting are not directly comparable. The context interleaves articles and topics to preserve coverage. Context order is therefore not a global sort by score. Database and Chroma metadata retained article ID, URL, chunk position and title. No ingestion, embedding replacement or global confidence-threshold reduction was needed.

**Root cause.** Query wording caused broad-brand and import/claim results to dominate. In case B, the generation step accepted a related but wrong actor/action pair. The exact-quote validator correctly established that the sentence exists in its cited source. It cannot establish that importing records answers a self-service question.

## Fix and verification

- Added narrow routing for familiar, unqualified registration and member listing questions, using member-facing query vocabulary and known indexed article IDs. The existing 0.32 threshold, source metadata validation and all other retrieval paths remain in force. Missing routed evidence stays missing.
- Routed listing evidence excludes import and claim documentation. Specific requests outside the route retain ordinary retrieval and must be supported by relevant passages.
- A recognized two-part question retrieves both topics and validates evidence separately for each. Results are merged with correctly numbered citations. If either part lacks valid evidence, the combined answer abstains.
- Added six Chroma-backed regressions for the requested cases. Tests for unsupported generation use a controlled model response to exercise abstention, separate from the live check.

Using the updated FastAPI app with the existing index and live Gemini, independent tests returned HTTP 200 for registration (Join page citation), listing (member profile citation), the combined question (both sources), and an explicit Instant Business Data question (import article). A retinal-scan signup question returned insufficient_evidence and a human review reference. The missing-evidence regression returned no_matches.

The fixes are deliberately narrow. They do not guarantee every paraphrase will route, and extracted advice may omit plan-specific steps. Article IDs are maintained as a reviewed set; removing one does not cause another workflow's documentation to be treated as equivalent. The combined path makes two model calls and can cost more or abstain if either call fails.
The final Knowledge Brain suite passed 42 tests, including all six new regressions. Ruff passed. Chroma emitted one existing Python deprecation warning.

## Paraphrase and visibility follow-up audit

The long service-provider question was reproduced on port 8001. It returned insufficient_evidence. The previous router was anchored to whole-question patterns. The narrative opening, “get an account,” “publish their business information,” and “customers can find them” missed those patterns. Ordinary retrieval ranked Setup Essentials, leads for claim listings and Instant Business Data ahead of member workflow evidence.

The new first pass matches intent concepts across the question. It separates registration, member profile completion, and visibility. The original patterns remain as a fallback. CSV, importing, claiming an existing listing and qualified requests such as biometric registration or bypassing approval stay outside the curated paths. Per-intent semantic searches use the same 0.32 threshold and retain the stored article ID, Chroma chunk ID and URL. The merged context preserves topic coverage. Scores reflect distinct queries and should not be compared as if calculated against one query. The system still validates numbered source references and exact quote text.

Visibility never follows from saving a profile. It uses exact conditional excerpts from [membership plan search visibility](https://support.brilliantdirectories.com/support/solutions/articles/12000049274-finance-membership-plans-search-visibility) and [manual approval](https://support.brilliantdirectories.com/support/solutions/articles/12000010781-manually-approve-new-member-signups). Search results depend on plan searchability and permitted viewers. Where the plan requires approval, a signup can remain on hold. The system cannot verify a particular directory's settings. If visibility or approval evidence is missing, it explicitly abstains on that part, retains any separately verified excerpts, and exposes insufficient_evidence to the human review path.

### Same-index retrieval comparison

| Query | Previous first chunk | New first chunk and coverage |
|---|---|---|
| Long service-provider scenario | 12000051027:1 · 0.6174 | 12000049274:0 · 0.6947; also Join :1, profile :0 and approval :1 |
| Provider joins a directory | 5000690567:0 · 0.4409 | Join 12000068749:1 · 0.4878 |
| New professional gets listed | 12000105769:0 · 0.4491 | Visibility 12000049274:0 · 0.6947; profile and approval present |
| Service providers create an account | 12000075702:0 · 0.5362 | Join 12000068749:1 · 0.4878 |
| Members publish business information | 12000005546:0 · 0.5518 | Visibility 12000049274:0 · 0.6947; profile and approval present |
| Become visible in directory search | 12000034876:0 · 0.5252 | Visibility 12000049274:0 · 0.6947; approval present |
| Owner adds a profile | 12000090343:5 · 0.5420 | Profile steps 12000090343:0 · 0.7287 |
| Sign up and create a listing | 12000090343:1 · 0.6094 | Join 12000068749:1 · 0.4878; profile steps present |
| CSV business-listing import | 5000558475:10 · 0.6980 | Unchanged; still ordinary import retrieval |
| Retinal scan registration | 12000075702:0 · 0.3550 | Unchanged; no special routing and abstained in live API |
| Guarantee public listing without approval | 12000021982:0 · 0.5050 | Unchanged; no special routing and abstained in live API |

The long question returned four citations through the updated FastAPI app and live Gemini: Join page, profile completion, search visibility and manual approval. It stated that the actual directory settings could not be verified. Two positive cases initially did not answer: “publish their business information” encountered a provider HTTP error, and “add their profile” returned insufficient evidence despite the right chunks. Those were retried after applying the scoped wording consistently to single intents. Detailed runs and retries are in ignored local data/raw/paraphrase-before.json and data/raw/paraphrase-after.json.

Final verification against the existing index and updated FastAPI app returned cited answers for the eight requested positive/control cases and the original long paraphrase. The retinal-scan and approval-guarantee controls returned insufficient_evidence, zero citations and escalation references. A retry briefly returned a manual-verification quote for the guarantee question. The final guard explicitly abstains on that qualified visibility claim. For the narrowly routed how-to questions, canonical text now comes directly from the retrieved chunks when the checked wording is present. If that wording changes, the model may select an excerpt from the same vetted passages. Both paths use the same final validation. The final suite passed 56 tests, including 14 new paraphrase and visibility cases. Ruff passed. Chroma emitted its existing deprecation warning.

## Five-intent photographer audit — 14 December 2026

The exact photographer prompt asked about joining, creating a company profile, adding business information, appearing in search immediately and skipping administrator approval. Before the fix the running API returned only the profile guide. The old router detected self_service_listing alone. Its context started with 12000090343:0 (0.7287), followed by 12000086978:0 (0.4560), 12000090343:6 (0.5970), 12000086978:4 (0.4421) and 12000090343:3 (0.5463). Registration, business information, search settings and approval did not have independent evidence slots.

The complete-process path requires multiple matching lifecycle cues. It retrieves each step independently through the current vector index and looks for a relevant excerpt in its indexed source. The original similarity threshold of 0.32, active article metadata checks and verbatim quote validation still apply. A chunk can cover only one step in this path. Every step has a supported or insufficient-evidence status before the final answer is assembled. Unsupported steps receive an explicit explanation and preserve the supported parts. An unverifiable site-specific visibility or approval claim yields insufficient_evidence and a human review reference.

| Intent | Retrieved chunk | Cosine similarity | Citation | Verified coverage |
|---|---|---:|---:|---|
| Account registration | 12000068749:0 | 0.5641 | 1 | Access the public Join page through the site or main menu. |
| Company profile | 12000090343:0 | 0.7208 | 2 | Complete the profile after signup and choose Company/Organization. |
| Business information | 12000090343:1 | 0.5132 | 2 | Enter the phone number, company name and short description. |
| Search visibility | 12000049274:0 | 0.7428 | 3 | Searchability depends on plan settings and viewer permissions. |
| Administrator approval | 12000010781:1 | 0.6627 | 4 | A plan set to require approval can keep accounts on hold and invisible until approved. |

The profile and information steps use two distinct chunks from one article. The public citation list has four unique article links. The API's intent_coverage map preserves article IDs, chunk IDs, URLs and citation numbers for all five steps.

The exact original question returned HTTP 200 against the running API on port 8001 and through the Knowledge Brain UI. Chromium rendered five sections, displayed the human review notice and opened the manual-approval source in the Source Inspector. Image extraction and the inspector were unchanged. This evidence establishes the documented workflow. It cannot confirm the actual settings or promise immediate public visibility for a particular directory. The route is intentionally limited to the member workflow and approved evidence excerpts. Unfamiliar phrasing can still use existing retrieval and may abstain.
Rechecked all ten paraphrases through the updated FastAPI app with the existing index. Every case returned HTTP 200, five supported intent slots and four distinct article citations. The three negative controls (guaranteed visibility without approval, bypassing administrator approval and an unsupported blockchain-based membership-plan workflow) each returned insufficient_evidence, zero citations and a human-review escalation.
Final regression run: 72 Python tests passed, including 16 new tests for the full workflow, distinct evidence slots, omissions and negative cases. Ruff passed. Chroma emitted one existing deprecation warning.

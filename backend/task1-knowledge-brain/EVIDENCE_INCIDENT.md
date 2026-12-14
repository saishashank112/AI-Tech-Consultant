# CSV import evidence incident

The precise query was “How do I import categories from a CSV?” On the existing application, POST /api/v1/chat returned HTTP 200, reason invalid_evidence and an escalation ID. The reproduction opened a separate escalation.

## Request trace

1. The API's Chat schema trims input. The text-only request reaches Brain.chat and respond without screenshot expansion. The encoder embeds the query for Chroma.
2. Chroma ranks by cosine distance. Index.search applies the 0.32 similarity threshold, active SQLite article checks, and exact text deduplication. There is no separate reranker.
3. Chroma held three chunks from article 5000558401, How To Import Categories Via CSV File. The highest-ranked chunk describes the import menu and warns about deleting existing categories. The next chunk describes downloading the template and the third describes uploading the file. All three map to the same stored article and URL.

| Prompt source | Chunk ID | Similarity | Content |
|---|---|---:|---|
| 1 | 5000558401:1 | 0.8214 | Category columns and Members → Member Categories → Import Categories |
| 2 | 5000558401:0 | 0.7802 | Download the Category Structure Import Template |
| 3 | 5000558401:2 | 0.7289 | Upload instructions and the category reset warning |
| 4 | 12000052823:0 | 0.7123 | Manual category creation and a link to the CSV guide |
| 5 | 5000558475:4 | 0.7096 | Member CSV category fields |

4. The prompt includes numbered passages with titles and text. Chroma metadata including article, URL, position, modified and category stays attached to the server-side result. This allows the server to build citations without trusting model-generated URLs.
5. The raw Gemini response was valid JSON with two entries referencing prompt sources 2 and 1. Both used the key text; neither supplied quote. For example, the second entry began with {"source":1,"text":"can be seen in each one. Column A will have all of the Top-Level Categories ..."} (abbreviated). In grounded(), Decision.model_validate_json raised ValidationError for the missing field. The response never reached source number or quote matching.
6. Brain.chat opened an escalation and returned the reason and ID with no citations. The frontend formats the reason as “Invalid evidence” and shows “Sent for human review.”

## Fix and results

Gemini receives a JSON response schema for evidence selection. The validator accepts one excerpt field, either canonical quote or legacy text. Source indexes remain strict integers and must refer to retrieved passages. Excerpts must occur verbatim in the cited passage. Chroma results now include the actual chunk ID and verify its article ID, position, title and URL against the active article before returning it. There was no re-ingestion or frontend change.

The fixed browser response returned HTTP 200, reason null, no escalation, and a citation to [the CSV import guide](https://support.brilliantdirectories.com/support/solutions/articles/5000558401-how-to-import-categories-via-csv-file). The Source Inspector loaded article 5000558401. Live mailbox creation and directory CSS questions cited articles 5000558363 and 5000559709, respectively. The Neptune forecast question returned no_matches, no citations and a human review reference.

This verifies the specific question and citation pipeline. It does not measure overall answer completeness. The extractive answer can omit steps that appear in the cited article.

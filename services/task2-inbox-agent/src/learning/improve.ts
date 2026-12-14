import type { Store } from "../services/store.js";

export function proposeFromFeedback(store: Store) {
  const analytics = store.analytics();
  const patterns = Object.entries(analytics.correctionPatterns);
  const guidance = patterns
    .filter(([, stats]) => stats.bodies + stats.subjects >= 2)
    .map(
      ([category, stats]) =>
        category +
        ": " +
        (stats.rejected
          ? "Recheck the primary customer request and flag ambiguity before routing."
          : "Check the requested outcome, and consistently separate product facts from account-specific questions."),
    )
    .join(" ");
  return store.propose(
    guidance ||
      "Classify the primary requested action rather than incidental keywords. Distinguish a product how-to from requests about an individual account. Flag mixed, uncertain or account-specific requests for manual review.",
  );
}

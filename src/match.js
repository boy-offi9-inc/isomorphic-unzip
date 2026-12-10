/**
 * Normalizes a `whatYouNeed` selector to an array. Accepts the documented
 * array form plus, for convenience, a single string / RegExp / predicate —
 * anything else becomes an empty list so the matcher (which calls .some)
 * never crashes on bad input.
 */
function normalizeWhatYouNeed(whatYouNeed) {
  if (whatYouNeed == null) return [];
  if (Array.isArray(whatYouNeed)) return whatYouNeed;
  if (typeof whatYouNeed === "string" || whatYouNeed instanceof RegExp || typeof whatYouNeed === "function") {
    return [whatYouNeed];
  }
  return [];
}

/**
 * Matches an entry name against a `whatYouNeed` list. Supports string
 * (case-insensitive exact match — matches the original isomorphic-unzip's
 * behavior), RegExp, and predicate function. Shared between the sync
 * (unzipSync-based) and streaming extraction paths so matching semantics
 * never drift between the two.
 */
function matchesWhatYouNeed(entryName, whatYouNeed) {
  const wants = normalizeWhatYouNeed(whatYouNeed);
  return wants.some((want) => {
    if (typeof want === "string") {
      return entryName.toLowerCase() === want.toLowerCase();
    }
    if (want instanceof RegExp) {
      return want.test(entryName);
    }
    if (typeof want === "function") {
      return want(entryName) === true;
    }
    return false;
  });
}

module.exports = { matchesWhatYouNeed, normalizeWhatYouNeed };

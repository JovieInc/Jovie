/** Pure context policy shared by research and the existing agent boundaries. */
export const REQUIREMENTS_SCHEMA = 'jovie-research-requirements/v1';

const PRIMARY_SIGNAL =
  /\b(dependenc\w*|npm|pnpm|package version|third[- ]party|vendor|sdk|external api|official (?:documentation|docs)|api reference|api deprecat\w*|breaking change|upgrade guide|migration guide|changelog|release notes|app store|play store|store review|legal|compliance|pricing|rate limits?)\b/i;
const RECENT_SIGNAL =
  /\b(recent(?:ly)?|trending|this (?:week|month)|last (?:7|30|thirty) days|last30days|what(?:'s| is) new|current (?:market|pricing|prices|alternatives|tools|versions?))\b/i;
const SOCIAL_SIGNAL =
  /(?:\/last30days\b|\blast30days\b|\b(?:reddit|hacker news|community (?:feedback|discussion|sentiment)|social (?:research|listening|sentiment)|public (?:complaints|frustration)|people (?:are )?(?:complaining|saying)|trending)\b)/i;
const DECISION_SIGNAL =
  /\b(architect(?:ure|ing)?|alternatives?|competitive|competitors?|market research|product strategy|benchmark|evaluate|recommend|choos(?:e|ing)|propos(?:e|al)|design (?:a |the )?new|build (?:a |the )?new)\b/i;
const LOCAL_ACTION =
  /\b(fix|repair|correct|rename|remove|delete|replace|update|adjust|align|format|reformat|refactor|bind|add|test|cover|dedup(?:e|licate)|sort)\b/i;
const LOCAL_SURFACE =
  /\b(typo|spelling|formatting|whitespace|indentation|lint|typecheck|imports?|unused|fixtures?|unit tests?|regression tests?|test coverage|receipts?|assertions?|snapshots?|padding|spacing|alignment|border|css|button|layout|docstrings?|comments?)\b/i;

function policy(decision, flags, rationale) {
  return {
    schema: REQUIREMENTS_SCHEMA,
    decision,
    external: Boolean(flags.external),
    recent: Boolean(flags.recent),
    social: Boolean(flags.social),
    official: Boolean(flags.official),
    rationale,
  };
}

/** A keyword miss is unknown scope, never proof that work is mechanical. */
export function classifyTaskRequirements({ text } = {}) {
  const input = String(text || '');
  const official = PRIMARY_SIGNAL.test(input);
  const latest = /\b(latest|newest)\b/i.test(input);
  const currentDocumentation =
    official && /\b(documentation|docs|api reference)\b/i.test(input);
  const releaseNews =
    /\b(releases?|release notes|changelog|news|changes|launches?)\b/i.test(
      input
    );
  // A freshly retrieved API reference can be current despite an old publication
  // date. Explicit recent-release/news questions still need dated evidence.
  const recent =
    RECENT_SIGNAL.test(input) ||
    (latest && (!currentDocumentation || releaseNews));
  const social = SOCIAL_SIGNAL.test(input);
  const decision = DECISION_SIGNAL.test(input);
  const externalUrl = [...input.matchAll(/https?:\/\/[^\s<>"')]+/gi)].some(
    ([url]) =>
      !/^https?:\/\/(?:github\.com\/JovieInc\/|linear\.app\/jovie(?:\/|$))/i.test(
        url
      )
  );
  if (official || recent || social || decision || externalUrl) {
    const signals = [
      official && 'current primary sources',
      recent && 'recent evidence',
      social && 'community evidence through /last30days',
      decision && 'existing solutions and alternatives',
      externalUrl && 'referenced external source',
    ].filter(Boolean);
    return policy(
      'research',
      { external: true, official, recent, social },
      `Bounded research required: ${signals.join('; ')}.`
    );
  }
  if (LOCAL_ACTION.test(input) && LOCAL_SURFACE.test(input)) {
    return policy(
      'local',
      {},
      'Positive mechanical scope identified; use relevant repository and prior-decision context without an external research prerequisite.'
    );
  }
  return policy(
    'discovery',
    {},
    'Scope is unclassified; perform bounded local discovery and refine the affected work before a consequential action. A missing keyword is not a local-work exemption.'
  );
}

/** Caller flags may strengthen requirements; spend limits cannot weaken them. */
export function resolveRequirements(request) {
  const inferred = classifyTaskRequirements({ text: request?.query });
  const supplied = request?.requirements || {};
  const social =
    inferred.social || request?.social === true || supplied.social === true;
  const recent = inferred.recent || supplied.recent === true;
  const official = inferred.official || supplied.official === true;
  const external =
    inferred.external ||
    supplied.external === true ||
    social ||
    recent ||
    official ||
    (Boolean(request?.freshness) && request.freshness !== 'evergreen');
  return policy(
    external ? 'research' : inferred.decision,
    { external, recent, social, official },
    external && !inferred.external
      ? 'Explicit evidence or freshness requirements require external research; localOnly and maxTier constrain execution, not evidence coverage.'
      : inferred.rationale
  );
}

/** Stable policy identity excludes explanatory wording and caller assertions. */
export function requirementsKey(requirements) {
  return JSON.stringify([
    REQUIREMENTS_SCHEMA,
    requirements.decision,
    requirements.external,
    requirements.recent,
    requirements.social,
    requirements.official,
  ]);
}

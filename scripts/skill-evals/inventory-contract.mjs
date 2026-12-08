export const WAIVER_CATEGORIES = new Set([
  'vendored-upstream',
  'alias-or-wrapper',
  'non-routable-procedure',
]);

export const MIN_REASON_LENGTH = 20;
export const MAX_WAIVER_DAYS = 365;

export const SKILL_EVAL_SCOPE_RE =
  /^(?:\.claude\/skills\/|\.agents\/skills\/|skills-lock\.json$|scripts\/skill-evals\/|scripts\/skill-packs\/|scripts\/skill-(?:catalog|lint|governance-guard)\.mjs$)/;

export {
  CASE_SCHEMA,
  CASES_DIR,
  parseIsoDate,
  toIsoDay,
  WAIVERS_PATH,
  WAIVERS_SCHEMA,
} from './inventory-io.mjs';

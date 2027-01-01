import { classifyCiRisk, loadCiHarnessManifest } from './ci-harness.mjs';
import { classifyCapyAdmissionRisk } from './cross-family-lane-admission.mjs';

export const CAPY_REVIEW_SKIP_NOTE =
  'Capy review skipped: credits used up until Jan 8';

export const CAPY_REVIEW_COSTS = Object.freeze({ medium: 5, high: 10 });

const HIGH_EFFORT_RULES = new Set([
  'billing-money',
  'auth-identity',
  'db-migrations',
]);

const SKIP_PATTERNS = [
  /\.(md|mdx|txt)$/i,
  /^docs\//,
  /(^|\/)(__snapshots__|__tests__|__fixtures__|fixtures)\//,
  /\.(test|spec)\.[cm]?[jt]sx?$/,
  /(^|\/)tests?\//,
  /\.snap$/,
  /(^|\/)generated\//,
  /\.generated\./,
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/,
  /^apps\/web\/(content|copy|locales|messages)\//,
];

const SECURITY_HEADER_PATTERNS = [
  /(^|\/)next\.config\.[cm]?[jt]s$/,
  /(^|\/)proxy\.ts$/,
  /(^|\/)middleware\.[jt]s$/,
  /security-headers|content-security-policy|csp\./i,
];

export const LARGE_DIFF = Object.freeze({ lines: 300, files: 12, roots: 3 });

export function isSkippableFile(file) {
  return SKIP_PATTERNS.some(pattern => pattern.test(file));
}

function workspaceRoot(file) {
  const [first, second] = file.split('/');
  return first === 'apps' || first === 'packages'
    ? `${first}/${second}`
    : first;
}

export function decideCapyReview({
  files,
  changedLines = 0,
  credits = undefined,
  author = '',
  manifest = loadCiHarnessManifest(),
}) {
  const reviewable = files.filter(file => !isSkippableFile(file));
  if (reviewable.length === 0) {
    return {
      review: false,
      reason: 'trivial: docs, tests, generated or lockfile only',
    };
  }
  if (/^(dependabot|renovate)(\[bot\])?$/i.test(author)) {
    return { review: false, reason: 'trivial: dependency bot bump' };
  }

  const classification = classifyCiRisk(reviewable, manifest);
  const reasons = classification.matchedRules
    .filter(rule => rule.level === 'high')
    .map(rule => rule.id);
  if (
    reviewable.some(file => SECURITY_HEADER_PATTERNS.some(p => p.test(file)))
  ) {
    reasons.push('security-headers');
  }
  const roots = new Set(reviewable.map(workspaceRoot));
  if (
    changedLines >= LARGE_DIFF.lines ||
    reviewable.length >= LARGE_DIFF.files ||
    roots.size >= LARGE_DIFF.roots
  ) {
    reasons.push('large-diff');
  }
  if (reasons.length === 0) {
    return { review: false, reason: 'trivial: no review-class risk signal' };
  }

  const effort = reasons.some(id => HIGH_EFFORT_RULES.has(id))
    ? 'high'
    : 'medium';
  const cost = CAPY_REVIEW_COSTS[effort];
  const admissionRisk = classifyCapyAdmissionRisk(reviewable);
  if (credits === undefined || credits === null || credits < cost) {
    return {
      review: false,
      reason: 'credits used up',
      reviewClass: reasons,
      effort,
      cost,
      // High-risk paths still need a Tim-triggered review. Other paths must
      // not sit in enroll waiting for credits (and must never post a skip
      // note that could be read as a waiver).
      stall: admissionRisk.high,
      holdEnroll: admissionRisk.high,
      riskTier: admissionRisk.high ? 'high' : 'medium',
    };
  }
  return {
    review: true,
    reason: 'review-class risk',
    reviewClass: reasons,
    effort,
    cost,
    stall: false,
    holdEnroll: false,
    riskTier: admissionRisk.high ? 'high' : 'medium',
  };
}

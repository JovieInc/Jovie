/**
 * Reserved-list approval routing as code (JOV-17530): only the reserved list
 * reaches Tim (spend, outbound to real people, credentials and access, legal
 * and compliance, money movement, destructive production data, in-person
 * presence, or a taste call with no default). Everything else is the fleet's
 * to settle under standing fleet authority with the card's declared default,
 * else its recommendation. Spend and outbound are never fleet-approved.
 *
 * One table for Jovie and Summer: Summer keeps its card-specific pre-rules
 * (answered cards, founder questions) and calls `routeApproval` for the
 * rest. Jovie's guarded approval risks map onto the same list.
 */

import { matchRules } from './rules-first-decision.mjs';

/** Jovie approval risks that can never be fleet-approved. */
export const RESERVED_APPROVAL_RISKS = /** @type {const} */ ([
  'spend',
  'outbound',
  'secrets',
  'prod_data',
  'irreversible',
]);

/**
 * @typedef {{
 *   kind: 'outbound' | 'spend' | 'taste' | 'decision',
 *   title: string,
 *   body?: string,
 *   recommendation?: string,
 *   defaultIfSilent?: string | null,
 *   defaultDecision?: string | null,
 *   amountUsd?: number | null,
 *   risk?: string | null,
 * }} ApprovalCard
 */
/**
 * @typedef {{ route: 'needs-tim' } | { route: 'fleet', decision: 'approve' | 'reject' }} ApprovalRoute
 */

const COMPLIANCE =
  /\b(tax (?:returns?|filings?)|income tax|franchise tax|irs|ftb|foreign qualification|workers'? comp(?:ensation)? audit|payroll (?:forms?|provider|account|taxes)|w-?2s?|1099s?|secretary of state|legal\/compliance)\b/i;
const BUSINESS_OR_ACCESS =
  /\b(mvp pricing|pricing decision|live prices|live stripe|stripe product|registered mesh peer|mesh registration|token binding)\b/i;
const LEGAL_OR_MONEY =
  /\b(legal|lawyer|contract|lawsuit|trademark|terms of service|privacy policy|dpa|gdpr|bank|wire|transfer funds|refund|payout|invoice)\b/i;
const RESERVED_WORDS =
  /\b(credential|api[- ]?key|access token|password|access grant|grant access|permission|oauth|legal|lawyer|contract|terms of service|privacy policy|dpa|gdpr|trademark|lawsuit|wire|transfer funds|refund|payout|bank|delete (?:prod|production|customer|user) data|drop table|irreversible|destructive)\b/i;
const PRESENCE =
  /\b(?:in person|in the room|on camera|film(?:ing)? (?:yourself|you)|record (?:a |the |your )?(?:video|voiceover|voice ?memo|demo video|selfie)|physically (?:present|there|attend|sign|be)|show up (?:in person|at the (?:office|venue|studio|event|meeting|show))|attend (?:the |a |an )?(?:meeting|event|conference|dinner|show|signing|hearing|panel|interview)|notari[sz]e (?:\w+ ){0,3}(?:document|form|deed|affidavit|letter)s?|in front of a notary|wet signature)\b/i;
const NO_SPEND_DEFAULT =
  /\b(no (?:plan )?(?:upgrade|spend|top-?up|purchase)|don'?t (?:buy|upgrade|spend|top up)|prun(?:e|ing)|\$0\b)/i;
const DECLINE_DEFAULT =
  /\b(?:do not|don'?t|not)\s+(?:grant|granted|create|buy|send|issue)\b|\bnot granted\b/i;
const GRANT_ACCESS = /\bgrant\b[^.\n]{0,40}\baccess\b/i;

/** @param {ApprovalCard} card */
const textOf = card =>
  [
    card.title,
    card.body ?? '',
    card.recommendation ?? '',
    card.defaultIfSilent ?? '',
  ].join('\n');
/** @param {ApprovalCard} card */
const declaredDefault = card =>
  card.defaultDecision === 'approve' || card.defaultDecision === 'reject'
    ? card.defaultDecision
    : null;
/** @param {ApprovalCard} card */
const spends = card => card.kind === 'spend' || (card.amountUsd ?? 0) > 0;
/** @param {ApprovalCard} card */
const reservedRisk = card =>
  typeof card.risk === 'string' &&
  /** @type {readonly string[]} */ (RESERVED_APPROVAL_RISKS).includes(
    card.risk
  );

/** Silence declines on a card with no money, no recipient and no legal duty. */
/** @param {ApprovalCard} card */
function silenceMeansNo(card) {
  if (spends(card) || card.kind === 'outbound' || reservedRisk(card)) {
    return false;
  }
  const text = textOf(card);
  if (
    COMPLIANCE.test(text) ||
    BUSINESS_OR_ACCESS.test(text) ||
    LEGAL_OR_MONEY.test(text)
  ) {
    return false;
  }
  return (
    card.defaultDecision === 'reject' ||
    DECLINE_DEFAULT.test(card.defaultIfSilent ?? '')
  );
}

const NEEDS_TIM = /** @type {const} */ ({ route: 'needs-tim' });
const FLEET_REJECT = /** @type {const} */ ({
  route: 'fleet',
  decision: 'reject',
});
const FLEET_APPROVE = /** @type {const} */ ({
  route: 'fleet',
  decision: 'approve',
});

/** @type {readonly import('./rules-first-decision.mjs').DecisionRule<ApprovalCard, ApprovalRoute>[]} */
export const RESERVED_APPROVAL_RULES = [
  {
    id: 'spend-no-spend-default',
    label: FLEET_REJECT,
    note: 'A spend card whose default spends nothing: the fleet applies the no.',
    test: card =>
      spends(card) &&
      (card.defaultDecision === 'reject' ||
        NO_SPEND_DEFAULT.test(card.defaultIfSilent ?? '') ||
        NO_SPEND_DEFAULT.test(card.recommendation ?? '')),
  },
  { id: 'spend', label: NEEDS_TIM, note: 'Spends money.', test: spends },
  {
    id: 'reserved-risk',
    label: NEEDS_TIM,
    note: 'The server-derived approval risk is on the reserved list.',
    test: reservedRisk,
  },
  {
    id: 'legal-compliance',
    label: NEEDS_TIM,
    note: 'Tax, payroll or other compliance filing.',
    test: card => COMPLIANCE.test(textOf(card)),
  },
  {
    id: 'outbound-to-real-people',
    label: NEEDS_TIM,
    note: 'Sends to people outside the company.',
    test: card => card.kind === 'outbound',
  },
  {
    id: 'live-business-or-access',
    label: NEEDS_TIM,
    note: 'Live pricing, Stripe products or mesh access.',
    test: card => BUSINESS_OR_ACCESS.test(textOf(card)),
  },
  {
    id: 'silence-means-no',
    label: FLEET_REJECT,
    note: 'Silence grants, buys and sends nothing: the fleet applies the no.',
    test: silenceMeansNo,
  },
  {
    id: 'access-grant',
    label: NEEDS_TIM,
    note: 'Grants access.',
    test: card => GRANT_ACCESS.test(textOf(card)),
  },
  {
    id: 'reserved-word',
    label: NEEDS_TIM,
    note: 'Credentials, legal, money movement or destructive production data.',
    test: card => RESERVED_WORDS.test(textOf(card)),
  },
  {
    id: 'presence',
    label: NEEDS_TIM,
    note: 'Needs Tim in person, on camera or at a signing.',
    test: card => PRESENCE.test(textOf(card)),
  },
  {
    id: 'taste-without-default',
    label: NEEDS_TIM,
    note: 'A taste call with no declared default.',
    test: card => card.kind === 'taste' && declaredDefault(card) === null,
  },
  {
    id: 'declared-default',
    label: FLEET_APPROVE,
    note: 'Non-reserved card: the fleet applies its declared default.',
    test: card => declaredDefault(card) !== null,
  },
  {
    id: 'non-reserved',
    label: FLEET_APPROVE,
    note: 'Non-reserved card: the fleet approves the recommendation.',
    test: () => true,
  },
];

/**
 * Route one approval card. Always settles with no model call.
 * @param {ApprovalCard} card
 * @returns {{ ruleId: string } & ApprovalRoute}
 */
export function routeApproval(card) {
  const match = matchRules(RESERVED_APPROVAL_RULES, card);
  if (match.decidedBy !== 'rule') {
    throw new Error('reserved approval rules must end in a catch-all');
  }
  if (match.ruleId === 'declared-default') {
    return {
      route: 'fleet',
      decision: /** @type {'approve' | 'reject'} */ (declaredDefault(card)),
      ruleId: match.ruleId,
    };
  }
  return { ...match.label, ruleId: match.ruleId };
}

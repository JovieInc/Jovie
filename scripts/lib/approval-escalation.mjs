/**
 * One approval escalation path: domain owner, then frontier, then Tim.
 *
 * Tim is last and only for unique context, physical presence, spend, or
 * outreach. The frontier hop is Capy answer-only GPT on ChatGPT seats.
 * Hop events go through the CAMT-87 factory store seam.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  capyTriggerGaps,
  createLiveCapyClient,
  runCapyFrontierHop,
} from './capy-frontier-hop.mjs';
import { loadDomainOwners, ownerForDomain } from './domain-owners.mjs';
import { appendFactoryEvent, hopEvent } from './factory-event-store.mjs';

export const LEDGER_PATH = 'canon/approval-escalation-ledger.json';
export const LEDGER_SCHEMA = 'jovie-approval-escalation-ledger/v1';
export const COUNT_BASELINE_PATH =
  'scripts/approval-escalation-count-baseline.json';
export const TIM_REASONS = Object.freeze([
  'unique-context',
  'physical-presence',
  'spend',
  'outreach',
]);
export const ESCALATION_RECEIPT_PREFIX = 'Escalation-ladder:';

/**
 * @param {string} question
 */
export function normalizeQuestion(question) {
  return String(question ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * @param {string} question
 */
export function questionKey(question) {
  return createHash('sha256')
    .update(normalizeQuestion(question))
    .digest('hex')
    .slice(0, 16);
}

/**
 * @param {string} [root]
 */
export function loadLedger(root = process.cwd()) {
  return JSON.parse(readFileSync(resolve(root, LEDGER_PATH), 'utf8'));
}

/**
 * @param {string} [root]
 */
export function loadCountBaseline(root = process.cwd()) {
  return JSON.parse(readFileSync(resolve(root, COUNT_BASELINE_PATH), 'utf8'));
}

/**
 * @param {unknown} ledger
 * @param {{ openEscalations?: number }} baseline
 * @returns {string[]}
 */
export function validateLedger(ledger, baseline) {
  const problems = [];
  if (!ledger || typeof ledger !== 'object') {
    return [`${LEDGER_PATH}: ledger is missing`];
  }
  const value = /** @type {Record<string, unknown>} */ (ledger);
  if (value.schema !== LEDGER_SCHEMA) {
    problems.push(`${LEDGER_PATH}: schema must be ${LEDGER_SCHEMA}`);
  }
  const open = Number(value.openEscalations);
  if (!Number.isInteger(open) || open < 0) {
    problems.push(
      `${LEDGER_PATH}: openEscalations must be a non-negative integer`
    );
  }
  const allowed = Number(baseline?.openEscalations);
  if (Number.isInteger(open) && Number.isInteger(allowed) && open > allowed) {
    problems.push(
      `${LEDGER_PATH}: openEscalations ${open} grew past shrink-only baseline ${allowed}`
    );
  }
  const questions = value.questions;
  if (!questions || typeof questions !== 'object') {
    problems.push(`${LEDGER_PATH}: questions map is required`);
    return problems;
  }
  for (const [key, entry] of Object.entries(
    /** @type {Record<string, { answers?: number, codifiedAs?: { kind?: string, path?: string } }>} */ (
      questions
    )
  )) {
    const answers = Number(entry?.answers);
    if (!Number.isInteger(answers) || answers < 0) {
      problems.push(
        `${LEDGER_PATH}: ${key} answers must be a non-negative integer`
      );
      continue;
    }
    if (answers >= 2) {
      const kind = entry?.codifiedAs?.kind;
      const path = entry?.codifiedAs?.path;
      if (!['lint', 'guidance', 'check'].includes(kind) || !path) {
        problems.push(
          `${LEDGER_PATH}: ${key} was answered twice and must become a lint rule, guidance doc, or check`
        );
      }
    }
  }
  return problems;
}

/**
 * Record an answer. The second identical answer requires a codified artifact.
 *
 * @param {ReturnType<typeof loadLedger>} ledger
 * @param {string} question
 * @param {{ kind: 'lint' | 'guidance' | 'check', path: string } | null} [codifiedAs]
 */
export function recordAnswer(ledger, question, codifiedAs = null) {
  const key = questionKey(question);
  const current = ledger.questions[key] ?? {
    question: normalizeQuestion(question),
    answers: 0,
  };
  current.answers += 1;
  if (codifiedAs) current.codifiedAs = codifiedAs;
  ledger.questions[key] = current;
  if (current.answers >= 2 && current.codifiedAs) {
    ledger.openEscalations = Math.max(0, Number(ledger.openEscalations) - 1);
  } else if (current.answers === 1) {
    ledger.openEscalations = Number(ledger.openEscalations) + 1;
  }
  return current;
}

/**
 * @param {string} domain
 * @param {Record<string, unknown>} context
 * @param {ReturnType<typeof loadDomainOwners>} registry
 */
export function timReasonFor(domain, context, registry) {
  if (typeof context.timReason === 'string') return context.timReason;
  const entry = registry.domains?.[domain];
  if (entry?.timReason) return entry.timReason;
  if (context.trueTaste) return 'unique-context';
  return null;
}

/**
 * @param {string} question
 * @param {string} domain
 * @param {Record<string, unknown>} [context]
 */
export async function escalate(question, domain, context = {}) {
  const root = /** @type {string} */ (context.root ?? process.cwd());
  const registry = context.registry ?? loadDomainOwners(root);
  const owner = ownerForDomain(registry, domain);
  if (!owner) {
    throw new Error(`unknown domain: ${domain}`);
  }
  const now = /** @type {string} */ (context.now ?? new Date().toISOString());
  const hops = [];
  const events = [];
  const answers = /** @type {Record<string, string>} */ (context.answers ?? {});
  const recorded =
    answers[normalizeQuestion(question)] ??
    (typeof context.ownerAnswer === 'string' ? context.ownerAnswer : null);

  const logHop = async (hop, outcome, hopOwner, model) => {
    const event = hopEvent({
      hop,
      domain: owner.domain,
      question: String(question),
      outcome,
      owner: hopOwner,
      model,
      firstSeen: now,
      link: typeof context.link === 'string' ? context.link : null,
    });
    const written = await appendFactoryEvent(event, {
      store:
        context.store &&
        typeof context.store === 'object' &&
        'append' in context.store
          ? /** @type {{ append: (event: import('./factory-event-store.mjs').ApprovalEscalationHopEvent) => unknown }} */ (
              context.store
            )
          : undefined,
      root,
    });
    events.push(written);
    hops.push({
      hop,
      owner: hopOwner,
      model,
      outcome,
      store: written.landed ? 'landed' : written.seam,
    });
  };

  if (recorded) {
    await logHop('domain-owner', 'answered', owner.owner, owner.model ?? null);
    return {
      answeredBy: 'domain-owner',
      answer: recorded,
      hops,
      events,
      receipt: `${ESCALATION_RECEIPT_PREFIX} ${owner.domain} domain-owner`,
    };
  }

  await logHop('domain-owner', 'unanswered', owner.owner, owner.model ?? null);

  const frontier = registry.frontier ?? {};
  let frontierMissing = [];
  if (frontier.status === 'frozen') {
    await logHop(
      'frontier',
      'unimplemented-frozen',
      'frontier',
      frontier.primaryFamily ?? frontier.family ?? null
    );
  } else {
    const injected = context.capy;
    const live =
      injected && typeof injected === 'object'
        ? injected
        : await createLiveCapyClient({
            env: /** @type {NodeJS.ProcessEnv} */ (context.env ?? process.env),
            fetchImpl: /** @type {typeof fetch | undefined} */ (
              context.fetchImpl
            ),
            pollMs: typeof context.pollMs === 'number' ? context.pollMs : 1500,
            maxPolls:
              typeof context.maxPolls === 'number' ? context.maxPolls : 20,
            sleep: /** @type {((ms: number) => Promise<void>) | undefined} */ (
              context.sleep
            ),
          });
    if (!live) {
      frontierMissing = capyTriggerGaps({
        env: /** @type {NodeJS.ProcessEnv} */ (context.env ?? process.env),
        githubLogin:
          typeof context.githubLogin === 'string' ? context.githubLogin : null,
      });
      await logHop(
        'frontier',
        'unreachable',
        'frontier',
        frontier.primaryFamily ?? null
      );
    } else {
      try {
        const hop = await runCapyFrontierHop(
          /** @type {{
           *   listModels: () => Promise<{ items?: Array<{ id?: string, route?: string, billing?: string }> }>,
           *   ask: (input: { model: string, message: string, requestId: string }) => Promise<{ answer?: string | null, threadId?: string | null }>,
           * }} */ (live),
          {
            question: String(question),
            domain: owner.domain,
            context,
            frontier,
            root,
            requestId: `esc-${questionKey(question)}-${now}`,
          }
        );
        frontierMissing = hop.missing ?? [];
        await logHop(
          'frontier',
          hop.outcome,
          'frontier',
          hop.model ?? frontier.primaryFamily ?? null
        );
        if (hop.answer) {
          return {
            answeredBy: 'frontier',
            answer: hop.answer,
            hops,
            events,
            receipt: `${ESCALATION_RECEIPT_PREFIX} ${owner.domain} frontier`,
          };
        }
      } catch (error) {
        frontierMissing = [
          error instanceof Error ? error.message : 'Capy frontier hop failed',
        ];
        await logHop(
          'frontier',
          'unreachable',
          'frontier',
          frontier.primaryFamily ?? null
        );
      }
    }
  }

  const foundations =
    owner.domain === 'foundations' ||
    owner.domain === 'taste' ||
    Boolean(context.foundationsFirst);
  const reason = timReasonFor(owner.domain, context, registry);
  const timAllowed = TIM_REASONS.includes(reason);

  if (foundations && !context.trueTaste && !timAllowed) {
    return {
      answeredBy: null,
      hops,
      events,
      blocked: true,
      reason: 'domain-owner-unanswered',
      frontierMissing,
      receipt: `${ESCALATION_RECEIPT_PREFIX} ${owner.domain} domain-owner-unanswered`,
    };
  }

  if (!timAllowed) {
    return {
      answeredBy: null,
      hops,
      events,
      blocked: true,
      reason: 'tim-not-allowed',
      frontierMissing,
      receipt: `${ESCALATION_RECEIPT_PREFIX} ${owner.domain} stopped-before-tim`,
    };
  }

  await logHop('tim', 'ovie-ask', 'tim', null);
  return {
    answeredBy: null,
    hops,
    events,
    timAsk: {
      hop: 'tim',
      reason,
      blocking: false,
      channel: 'ovie',
    },
    frontierMissing,
    receipt: `${ESCALATION_RECEIPT_PREFIX} ${owner.domain} tim ${reason}`,
  };
}

const DIRECT_TIM_PING =
  /(?:\b(?:ping|ask|escalate to|waiting on|blocked on)\s+Tim\b|@TimWhite\b|\bneeds-tim\b)/i;

export const PING_SCAN_ALLOW = Object.freeze([
  'docs/operations/APPROVAL_ESCALATION_LADDER.md',
  'scripts/approval-escalation-check.mjs',
  'scripts/lib/approval-escalation.mjs',
  'scripts/lib/capy-frontier-hop.mjs',
  'scripts/lib/domain-owners.mjs',
  'scripts/lib/factory-event-store.mjs',
  'scripts/lib/__tests__/approval-escalation.contract.test.mjs',
  'canon/domain-owners.json',
  'canon/approval-escalation-ledger.json',
]);

/**
 * @param {string} text
 */
export function hasEscalationReceipt(text) {
  return String(text ?? '').includes(ESCALATION_RECEIPT_PREFIX);
}

/**
 * @param {{ body?: string, addedLines?: Array<{ file: string, line: string }> }} input
 * @returns {string[]}
 */
export function scanDirectTimPings(input) {
  const problems = [];
  const body = input.body ?? '';
  if (body && DIRECT_TIM_PING.test(body) && !hasEscalationReceipt(body)) {
    problems.push('PR body pings Tim without an Escalation-ladder: receipt');
  }
  for (const row of input.addedLines ?? []) {
    if (PING_SCAN_ALLOW.includes(row.file)) continue;
    if (row.file.endsWith('.contract.test.mjs')) continue;
    if (DIRECT_TIM_PING.test(row.line) && !hasEscalationReceipt(row.line)) {
      problems.push(
        `${row.file}: direct Tim ping without the ladder: ${row.line.trim()}`
      );
    }
  }
  return problems;
}

/**
 * @param {string} root
 * @param {ReturnType<typeof loadLedger>} value
 */
export function writeLedger(root, value) {
  writeFileSync(
    resolve(root, LEDGER_PATH),
    `${JSON.stringify(value, null, 2)}\n`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const question = process.argv[2];
  const domain = process.argv[3];
  if (!question || !domain) {
    console.error(
      'usage: node scripts/lib/approval-escalation.mjs <question> <domain>'
    );
    process.exit(2);
  }
  const result = await escalate(question, domain, {
    trueTaste: process.argv.includes('--true-taste'),
    foundationsFirst: process.argv.includes('--foundations-first'),
  });
  console.log(JSON.stringify(result, null, 2));
}

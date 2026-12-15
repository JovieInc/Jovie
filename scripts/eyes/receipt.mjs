import { createHash } from 'node:crypto';
import { captureStoryId } from '../../.github/scripts/pr-visual-story-capture.mjs';
import {
  CHECKLIST_VERSION,
  DEFECT_CATEGORIES,
  DEFECT_SEVERITIES,
  isBlockingFinding,
} from '../../apps/web/lib/agent-os/visual-defects/checklist.ts';
import { VIEWPORTS } from './plan.mjs';

const SCHEMA = 'jovie.eyes/v1';
const MARKER = 'jovie-eyes/v1';
const ITEM = /^(\/(?!\/)[^\s\\]*|(?:apps\/web|packages\/ui)\/[^\s\\]+)$/;
const MODEL = /^openai\/[a-z0-9.-]+$/;
const MS = value => Number.isSafeInteger(value) && value >= 0;
const unique = values => new Set(values).size === values.length;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function planDigest(plan) {
  return createHash('sha256')
    .update(JSON.stringify([plan.routes, plan.stories, plan.missing]))
    .digest('hex');
}

export function verdict(receipt) {
  if (receipt.screens.some(screen => screen.findings.some(isBlockingFinding)))
    return 'findings';
  if (
    receipt.missing.length ||
    receipt.screens.some(screen => screen.status === 'unavailable')
  )
    return 'unavailable';
  if (receipt.screens.some(screen => screen.status !== 'scored'))
    return 'unscored';
  return receipt.screens.length ? 'clean' : 'no-ui';
}

export function makeReceipt(plan, screens, missing, latencyMs) {
  const receipt = {
    schema: SCHEMA,
    checklist: CHECKLIST_VERSION,
    head: plan.head,
    base: plan.base,
    plan: planDigest(plan),
    screens,
    missing: [...new Set([...plan.missing, ...missing])].sort(),
    models: [
      ...new Set(screens.map(screen => screen.model).filter(Boolean)),
    ].sort(),
    costUsd: 0,
    costBasis: screens.some(screen => screen.model)
      ? 'included-subscription'
      : 'no-model-calls',
    latencyMs,
  };
  return { ...receipt, status: verdict(receipt) };
}

export function exitCode(status, advisory = false) {
  if (advisory || status === 'clean' || status === 'no-ui') return 0;
  return status === 'findings' ? 1 : 2;
}

function validFinding(finding) {
  return (
    finding &&
    DEFECT_CATEGORIES.includes(finding.category) &&
    DEFECT_SEVERITIES.includes(finding.severity) &&
    Number.isFinite(finding.confidence) &&
    finding.confidence >= 0 &&
    finding.confidence <= 1
  );
}

function validScreen(screen) {
  if (
    !screen ||
    typeof screen.route !== 'string' ||
    !screen.route.startsWith('/') ||
    !ITEM.test(screen.route) ||
    !ITEM.test(screen.source) ||
    !Object.values(VIEWPORTS).includes(screen.width) ||
    screen.theme !== 'dark' ||
    !['captured', 'scored', 'unavailable'].includes(screen.status) ||
    ![null, 'creator-ready', 'admin'].includes(screen.persona) ||
    !MS(screen.captureMs) ||
    !MS(screen.reviewMs) ||
    screen.costUsd !== 0 ||
    !Array.isArray(screen.findings) ||
    screen.findings.length > 8 ||
    !screen.findings.every(validFinding)
  )
    return false;
  if (screen.imageSha256 !== null && !/^[a-f0-9]{64}$/.test(screen.imageSha256))
    return false;
  if (screen.model !== null && !MODEL.test(screen.model)) return false;
  if (screen.status === 'scored')
    return Boolean(screen.model && screen.imageSha256);
  return (
    screen.findings.length === 0 &&
    (screen.status !== 'captured' ||
      (screen.model === null &&
        screen.imageSha256 !== null &&
        screen.reviewMs === 0))
  );
}

export function validateReceipt(plan, receipt) {
  if (!receipt) return 'missing receipt';
  if (receipt.schema !== SCHEMA || receipt.checklist !== CHECKLIST_VERSION)
    return 'receipt schema or checklist changed';
  if (
    receipt.head !== plan.head ||
    receipt.base !== plan.base ||
    receipt.plan !== planDigest(plan)
  )
    return 'receipt does not match the exact head, merge base, and screen plan';
  if (
    !Array.isArray(receipt.screens) ||
    !receipt.screens.every(validScreen) ||
    !Array.isArray(receipt.missing) ||
    !unique(receipt.missing) ||
    !MS(receipt.latencyMs) ||
    receipt.costUsd !== 0
  )
    return 'invalid receipt fields';

  const { screens, missing } = receipt;
  const expected = [...plan.routes, ...plan.stories, ...plan.missing];
  const byRoute = new Map();
  for (const screen of screens) {
    const planned = plan.routes.includes(screen.route);
    const story =
      captureStoryId(screen.route) && plan.stories.includes(screen.source);
    if (!(story || (planned && screen.source === screen.route)))
      return 'receipt contains an unplanned screen';
    const group = byRoute.get(screen.route) ?? [];
    group.push(screen);
    byRoute.set(screen.route, group);
  }
  if (
    missing.some(item => !expected.includes(item)) ||
    plan.missing.some(item => !missing.includes(item)) ||
    [...plan.routes, ...plan.stories].some(
      item =>
        !missing.includes(item) &&
        !screens.some(screen => screen.route === item || screen.source === item)
    )
  )
    return 'receipt omitted a planned screen or unsupported path';
  for (const group of byRoute.values()) {
    if (
      !same(
        group.map(screen => screen.width).sort((a, b) => a - b),
        [390, 1440]
      ) ||
      !group.every(
        screen =>
          screen.source === group[0].source &&
          screen.persona === group[0].persona
      )
    )
      return 'receipt must cover each screen once per viewport';
  }
  const derived = makeReceipt(plan, screens, missing, receipt.latencyMs);
  if (
    !same(receipt.models, derived.models) ||
    receipt.costBasis !== derived.costBasis ||
    receipt.status !== derived.status ||
    screens.some(
      screen => screen.captureMs + screen.reviewMs > receipt.latencyMs
    )
  )
    return 'receipt verdict or metrics do not match its screens';
  return null;
}

export function advisoryMessage(plan, receipt) {
  if (!plan.routes.length && !plan.stories.length && !plan.missing.length)
    return 'no changed web screens';
  const error = validateReceipt(plan, receipt);
  return (
    error ??
    `${receipt.status} (${receipt.screens.length} viewport captures, ${receipt.missing.length} missing, $${receipt.costUsd} marginal cost, ${receipt.latencyMs}ms)`
  );
}

export function prNote(receipt) {
  const screens = receipt.screens.map(screen => {
    const {
      route,
      source,
      width,
      theme,
      persona,
      status,
      model,
      imageSha256,
      costUsd,
      captureMs,
      reviewMs,
    } = screen;
    const findings = screen.findings.map(
      ({ category, severity, confidence }) => ({
        category,
        severity,
        confidence,
      })
    );
    return {
      route,
      source,
      width,
      theme,
      persona,
      status,
      model,
      imageSha256,
      costUsd,
      captureMs,
      reviewMs,
      findings,
    };
  });
  const payload = JSON.stringify({ ...receipt, screens });
  return `<!-- ${MARKER} ${Buffer.from(payload).toString('base64url')} -->`;
}

export function parsePrNote(body) {
  const matches = [
    ...String(body ?? '').matchAll(/<!-- jovie-eyes\/v1 ([A-Za-z0-9_-]+) -->/g),
  ];
  if (!matches.length) return null;
  if (matches.length !== 1) throw new Error('expected one eyes receipt marker');
  return JSON.parse(Buffer.from(matches[0][1], 'base64url').toString('utf8'));
}

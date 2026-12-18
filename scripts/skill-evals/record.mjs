#!/usr/bin/env node
// Turn a skill failure into an eval case (JOV-16167). When an agent picks the
// wrong skill, misses the right one, or a skill's instructions lead it astray,
// it records the prompt here; the routing eval then holds every future PR to
// it, so the same papercut cannot come back.
//
//   node scripts/skill-evals/record.mjs --skill copywriting \
//     --should "rewrite the pricing page" --ref JOV-123
//   node scripts/skill-evals/record.mjs --skill design-system \
//     --should-not "write the onboarding email" --ref JOV-124
//   node scripts/skill-evals/record.mjs --skill copywriting \
//     --task "rewrite this headline: ..." --expect-excludes "unlock" --ref JOV-125
//   node scripts/skill-evals/record.mjs --from-receipt receipts.json \
//     --ref https://github.com/JovieInc/Jovie/actions/runs/123
//
// Writes scripts/skill-evals/cases/<skill>.json. Prompts must not contain
// secrets or customer data: they are committed. --from-receipt sources a red
// weekly eval (live.mjs receipts artifact) onto the task cases that caught
// the skill misleading the model, so a red run becomes recorded evidence
// without anyone remembering the manual flags.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RECEIPT_SCHEMA } from './live.mjs';
import { CASE_SCHEMA, CASES_DIR } from './route.mjs';

const SECRETISH =
  /\b(sk-[a-z0-9-]{12,}|gh[pousr]_[a-z0-9]{20,}|xox[abp]-[a-z0-9-]+|AKIA[0-9A-Z]{16}|eyJ[a-z0-9_-]{20,}\.)/i;

/**
 * Add one failure-sourced case; returns false when it was already there.
 * @param {{ root?: string, skill: string, kind: 'should' | 'shouldNot' | 'task',
 *   prompt: string, ref: string, expect?: Array<Record<string, any>>,
 *   today?: string }} options
 */
export function recordCase({
  root = process.cwd(),
  skill,
  kind,
  prompt,
  ref,
  expect = [],
  today = new Date().toISOString().slice(0, 10),
}) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(skill ?? '')) {
    throw new Error('--skill must be a skill name');
  }
  if (!prompt?.trim()) throw new Error('a prompt is required');
  if (!ref?.trim()) throw new Error('--ref is required: the issue or PR');
  if (SECRETISH.test(prompt)) {
    throw new Error('the prompt looks like it holds a secret; redact it');
  }
  const path = resolve(root, CASES_DIR, `${skill}.json`);
  const data = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : { schema: CASE_SCHEMA, skill, routing: {}, tasks: [] };
  const item = { prompt: prompt.trim(), source: 'failure', ref, added: today };
  if (kind === 'task') {
    if (expect.length === 0) throw new Error('a task needs an --expect-* rule');
    data.tasks ??= [];
    if (data.tasks.some(t => t.prompt === item.prompt)) return false;
    const id = `failure-${data.tasks.length + 1}`;
    data.tasks.push({ id, ...item, expect });
  } else {
    data.routing ??= {};
    data.routing[kind] ??= [];
    if (data.routing[kind].some(c => c.prompt === item.prompt)) return false;
    data.routing[kind].push(item);
  }
  mkdirSync(resolve(root, CASES_DIR), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
  return true;
}

/**
 * A red with/without verdict is a real misleading-skill incident (JOV-16167),
 * so the task cases that caught it carry the failing run as evidence. A
 * decisive negative lift (`no-lift`) sources every task pair where the
 * skill-led arm failed what the bare model got right; `error` receipts are
 * transport, not papercuts, and become re-run proposals; `inconclusive`
 * receipts keep their evidence without a case change. No new case is
 * invented: only refs land on cases that already gate the skill.
 * @param {{ root?: string, receipts: unknown, ref: string, today?: string }} options
 * @returns {{ recorded: Array<{ skill: string, id: string, ref: string }>,
 *   proposals: Array<{ skill: string, verdict: string, cause: string }> }}
 */
export function recordFromReceipt({
  root = process.cwd(),
  receipts,
  ref,
  today = new Date().toISOString().slice(0, 10),
}) {
  if (!ref?.trim()) throw new Error('--ref is required: the run or issue');
  const rows = Array.isArray(receipts) ? receipts : [receipts];
  const recorded = [];
  const proposals = [];
  for (const receipt of rows) {
    if (receipt?.schema !== RECEIPT_SCHEMA) {
      throw new Error('not a skill eval receipt');
    }
    const { skill, verdict } = receipt;
    if (verdict === 'earns-its-place' || verdict === 'inconclusive') continue;
    if (verdict === 'error') {
      proposals.push({
        skill,
        verdict,
        cause: `transport failed (${(receipt.errors ?? []).join('; ') || 'unknown'}); re-run, do not blame the skill`,
      });
      continue;
    }
    const path = resolve(root, CASES_DIR, `${skill}.json`);
    if (!existsSync(path)) {
      throw new Error(`no case file for ${skill}`);
    }
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (data.schema !== CASE_SCHEMA) {
      throw new Error(
        `${CASES_DIR}/${skill}.json: expected schema ${CASE_SCHEMA}`
      );
    }
    let changed = false;
    for (const result of receipt.results ?? []) {
      const task = (data.tasks ?? []).find(t => t.id === result.id);
      if (!task) continue;
      const misled =
        result.with?.pass === false &&
        result.without?.pass === true &&
        !result.with.error &&
        !result.without.error;
      if (!misled || task.failureRef === ref) continue;
      task.failureRef = ref;
      task.failureAt = today;
      changed = true;
      recorded.push({ skill, id: task.id, ref });
    }
    if (verdict === 'no-lift') {
      proposals.push({
        skill,
        verdict,
        cause:
          'decisive negative lift with the skill loaded; fix the body or prune it',
      });
    }
    if (changed) {
      mkdirSync(resolve(root, CASES_DIR), { recursive: true });
      writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
    }
  }
  return { recorded, proposals };
}

function main(argv) {
  const at = flag => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
  const receiptPath = at('--from-receipt');
  if (receiptPath) {
    if (
      argv.some(flag => ['--should', '--should-not', '--task'].includes(flag))
    ) {
      throw new Error('--from-receipt takes no --should/--should-not/--task');
    }
    const { recorded, proposals } = recordFromReceipt({
      receipts: JSON.parse(readFileSync(receiptPath, 'utf8')),
      ref: at('--ref'),
    });
    for (const row of recorded) {
      console.log(
        `[skill-evals] failure-sourced ${row.skill} case ${row.id} with ${row.ref}; run node scripts/skill-evals/live.mjs --skill ${row.skill} after the fix`
      );
    }
    for (const row of proposals) {
      console.log(
        `[skill-evals] proposal ${row.skill} (${row.verdict}): ${row.cause}`
      );
    }
    return;
  }
  const kinds = [
    ['--should', 'should'],
    ['--should-not', 'shouldNot'],
    ['--task', 'task'],
  ].filter(([flag]) => at(flag) !== undefined);
  if (kinds.length !== 1) {
    throw new Error('pass exactly one of --should, --should-not or --task');
  }
  const [[flag, kind]] = kinds;
  const expect = [];
  if (at('--expect-includes'))
    expect.push({ includes: at('--expect-includes') });
  if (at('--expect-excludes'))
    expect.push({ excludes: at('--expect-excludes') });
  if (at('--expect-regex')) expect.push({ regex: at('--expect-regex') });
  if (argv.includes('--expect-skill')) expect.push({ skillInvoked: true });
  const added = recordCase({
    skill: at('--skill'),
    kind: /** @type {'should' | 'shouldNot' | 'task'} */ (kind),
    prompt: at(flag),
    ref: at('--ref'),
    expect,
  });
  console.log(
    added
      ? `[skill-evals] recorded a ${kind} case for ${at('--skill')}; run node scripts/skill-evals/route.mjs, then fix the skill until it passes`
      : '[skill-evals] that case is already recorded'
  );
}

const invokedPath = process.argv[1]
  ? pathToFileURL(resolve(process.argv[1])).href
  : '';
if (import.meta.url === invokedPath) main(process.argv.slice(2));

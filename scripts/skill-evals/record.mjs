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
//
// Writes scripts/skill-evals/cases/<skill>.json. Prompts must not contain
// secrets or customer data: they are committed.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { collectCatalogVisibleSkills } from '../skill-catalog.mjs';
import { loadWaivers, WAIVERS_PATH } from './inventory.mjs';
import { CASE_SCHEMA, CASES_DIR } from './route.mjs';

const SECRETISH =
  /\b(sk-[a-z0-9-]{12,}|gh[pousr]_[a-z0-9]{20,}|xox[abp]-[a-z0-9-]+|AKIA[0-9A-Z]{16}|eyJ[a-z0-9_-]{20,}\.)/i;

/**
 * Add one failure-sourced case; returns false when it was already there.
 * @param {{ root?: string, skill: string, kind: 'should' | 'shouldNot' | 'task',
 *   prompt: string, ref: string, expect?: Array<Record<string, any>>,
 *   today?: string, skipCatalogCheck?: boolean }} options
 */
export function recordCase({
  root = process.cwd(),
  skill,
  kind,
  prompt,
  ref,
  expect = [],
  today = new Date().toISOString().slice(0, 10),
  skipCatalogCheck = false,
}) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(skill ?? '')) {
    throw new Error('--skill must be a skill name');
  }
  if (!skipCatalogCheck) {
    const catalog = new Set(
      collectCatalogVisibleSkills({ root }).map(entry => entry.name)
    );
    if (!catalog.has(skill)) {
      throw new Error(`--skill "${skill}" is not a catalog-visible skill`);
    }
  }
  const loaded = loadWaivers({ root });
  if (loaded.data?.waivers?.[skill]) {
    console.warn(
      `[skill-evals] warning: "${skill}" is listed in ${WAIVERS_PATH}; remove the waiver when adding routing eval coverage`
    );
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

function main(argv) {
  const at = flag => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };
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

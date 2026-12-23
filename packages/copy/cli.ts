#!/usr/bin/env tsx
/**
 * copy-gate CLI.
 *
 *   tsx packages/copy/cli.ts check [--diff-base <ref>] [files...]
 *       Lint customer-facing copy. With --diff-base only added lines are
 *       judged (legacy debt stays advisory). Exit 1 on any block finding.
 *   tsx packages/copy/cli.ts judge --tier <tier> --register <register> <file> [--facts facts.txt]
 *       Full gate (lint + judge panel). Needs AI_GATEWAY_API_KEY (use the Doppler wrapper).
 *   tsx packages/copy/cli.ts outreach-eval
 *       Live lane of the frozen simulated-yes eval (JOV-17768): every case runs
 *       through the real cross-family simulator with no rewrites. Known-good
 *       drafts must pass and known-bad drafts must fail. Prints the first-draft
 *       pass rate. Needs AI_GATEWAY_API_KEY (use the Doppler wrapper).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  extractCopy,
  extractFileCopy,
  JSX_SURFACE,
  surfaceRegisterFor,
} from './extract';
import { type CopyTier, gateCopy } from './judge';
import { lintCopy } from './lint';
import { HAND_WRITTEN_OFFER_CLAIM } from './offer-claim';
import {
  buildRecipientPersona,
  resolveSimulatorRoster,
  runSimulatedYesGate,
} from './outreach-gate';
import outreachCases from './outreach-gate-eval-cases.json' with {
  type: 'json',
};
import { summarizeSimulatedYes } from './outreach-metrics';
import type { CopyRegister } from './rules';
import { routedTransport } from './transport';

// Customer-facing paths and the register their text speaks in. Unlisted paths
// (internal docs, code, legal) are not copy-gated.
const PATH_REGISTERS: readonly [RegExp, CopyRegister][] = [
  [/^apps\/web\/content\//, 'jovie-marketing'],
  [/^apps\/web\/data\/support\w*Copy\.ts$/, 'jovie-product-ui'],
  [/^apps\/web\/data\/\w*Copy\.ts$/, 'jovie-marketing'],
  [/^apps\/web\/lib\/email\/templates\//, 'jovie-transactional'],
  [/^apps\/web\/lib\/chat\/onboarding-script\//, 'jovie-persona'],
];
const EXCLUDED = [/^apps\/web\/content\/legal\//, /\.test\.tsx?$/];

export function registerFor(path: string): CopyRegister | undefined {
  if (EXCLUDED.some(pattern => pattern.test(path))) return undefined;
  // Hand-written copy in page and component JSX is customer-visible too, not
  // only the registered copy modules.
  return (
    PATH_REGISTERS.find(([pattern]) => pattern.test(path))?.[1] ??
    surfaceRegisterFor(path)
  );
}

export { extractCopy };

function addedLines(path: string, base: string): Set<number> | null {
  const diff = execFileSync(
    'git',
    ['diff', '-U0', `${base}...HEAD`, '--', path],
    { encoding: 'utf8' }
  );
  // A committed deletion has no current copy to read. Other missing inputs
  // must still fail closed, even when their diff contains no added lines.
  if (/^deleted file mode \d+$/m.test(diff)) return null;
  const lines = new Set<number>();
  for (const [, start, count] of diff.matchAll(
    /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm
  )) {
    for (let offset = 0; offset < Number(count ?? 1); offset++)
      lines.add(Number(start) + offset);
  }
  return lines;
}

function check(args: string[]): number {
  const baseIndex = args.indexOf('--diff-base');
  const base = baseIndex >= 0 ? args.splice(baseIndex, 2)[1] : undefined;
  let blocked = 0;
  for (const path of args) {
    const register = registerFor(path);
    if (!register) continue;
    const only = base ? addedLines(path, base) : undefined;
    if (only === null) continue;
    for (const { lines, text } of extractFileCopy(
      readFileSync(path, 'utf8'),
      path
    )) {
      if (only && !lines.some(line => only.has(line))) continue;
      if (
        (only || JSX_SURFACE.test(path)) &&
        HAND_WRITTEN_OFFER_CLAIM.pattern.test(text)
      ) {
        blocked++;
        console.log(
          `${path}:${lines[0]} [${register}] ${HAND_WRITTEN_OFFER_CLAIM.id}: "${text.match(HAND_WRITTEN_OFFER_CLAIM.pattern)?.[0]}" ${HAND_WRITTEN_OFFER_CLAIM.message}`
        );
      }
      for (const finding of lintCopy(text, { register }).blocking) {
        blocked++;
        console.log(
          `${path}:${lines[0]} [${register}] ${finding.rule}: "${finding.match}" ${finding.message}`
        );
      }
    }
  }
  console.log(
    blocked
      ? `copy-gate: ${blocked} blocking finding(s). See canon/VOICE.md.`
      : 'copy-gate: clean'
  );
  return blocked ? 1 : 0;
}

async function judge(args: string[]): Promise<number> {
  const flag = (name: string) => {
    const index = args.indexOf(name);
    return index >= 0 ? args.splice(index, 2)[1] : undefined;
  };
  const tier = (flag('--tier') ?? 'standard') as CopyTier;
  const register = (flag('--register') ?? 'jovie-marketing') as CopyRegister;
  const factsFile = flag('--facts');
  const audience = flag('--audience') ?? 'the page reader';
  const goal = flag('--goal') ?? 'take the next step';
  const generatorModel = flag('--generator');
  // Positional file only after every flag is consumed.
  const file = args[0];
  if (!file) throw new Error('judge needs a file');
  const apiKey = process.env.AI_GATEWAY_API_KEY;
  const result = await gateCopy(
    readFileSync(file, 'utf8'),
    {
      register,
      tier,
      audience,
      goal,
      facts: factsFile
        ? readFileSync(factsFile, 'utf8').split('\n').filter(Boolean)
        : [],
      generatorModel,
    },
    routedTransport(apiKey)
  );
  console.log(JSON.stringify(result, null, 2));
  return result.status === 'pass' ? 0 : 1;
}

async function outreachEval(): Promise<number> {
  const transport = routedTransport(process.env.AI_GATEWAY_API_KEY);
  const simulators = resolveSimulatorRoster(
    JSON.parse(
      readFileSync(
        new URL('../../ops/registry/capacity.json', import.meta.url),
        'utf8'
      )
    ).modelFamilies
  );
  const results = [];
  let falseAccepts = 0;
  let goodPassed = 0;
  let good = 0;
  for (const testCase of outreachCases.cases) {
    const persona =
      outreachCases.personas[
        testCase.persona as keyof typeof outreachCases.personas
      ];
    const result = await runSimulatedYesGate({
      draft: { ...testCase.draft, writerModel: 'jovie/cold-template' },
      persona: persona ? buildRecipientPersona(persona) : null,
      transport,
      rewrite: async ({ previous }) => previous,
      maxRewrites: 0,
      simulators,
    });
    results.push(result);
    const passed = result.status === 'pass';
    const yes = result.rounds.at(-1)?.simulation?.yes;
    if (testCase.expect === 'pass') {
      good++;
      if (passed) goodPassed++;
    } else if (passed) falseAccepts++;
    console.log(
      `${testCase.expect} ${testCase.id}: ${result.status}${yes === undefined ? ' (lint)' : ` (yes ${yes}/5)`}`
    );
  }
  // A known-bad draft the live simulator passes is a gate defect. Known-good
  // drafts are scored by the simulator itself, so their live pass rate is the
  // calibration signal, not a pass/fail bar (the frozen CI eval holds that).
  console.log(
    JSON.stringify({
      ...summarizeSimulatedYes(results),
      knownGoodLivePassRate: good ? goodPassed / good : null,
      falseAccepts,
    })
  );
  return falseAccepts ? 1 : 0;
}

const [command, ...rest] = process.argv.slice(2);
if (process.argv[1]?.endsWith('cli.ts')) {
  const run = {
    check: async () => check(rest),
    judge: () => judge(rest),
    'outreach-eval': () => outreachEval(),
  }[command ?? ''];
  if (!run) {
    console.error(
      'usage: cli.ts check|judge|outreach-eval ... (landing: pnpm copy:landing)'
    );
    process.exit(2);
  }
  run().then(code => process.exit(code));
}

#!/usr/bin/env node
// Hermetic proof run for JOV-18435: compares copywriting SKILL A vs B using
// a deterministic mock relay (no Workers AI spend). Writes receipt JSON.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluateBlindAb, loadFixedTasks, readGitFile } from './ab-blind.mjs';

const SKILL = '.claude/skills/copywriting/SKILL.md';

const HELPFUL_SNIPPET = `
## Eval reminder (JOV-18435 proof)
Ban stock openers such as "Unlock the power" and "Without further ado"; lead with
what the reader gets.
`;

function mockRelay({ prompt }) {
  const lower = prompt.toLowerCase();
  const hasSkill = prompt.includes('<context');
  let text = 'unsure';
  if (lower.includes('unlock the power')) {
    text =
      hasSkill && prompt.includes('Eval reminder')
        ? 'Your fans see every release in one profile.'
        : 'Unlock the power of your music.';
  } else if (lower.includes('without further ado')) {
    text =
      hasSkill && prompt.includes('Eval reminder')
        ? 'Open your profile.'
        : 'Without further ado, open your profile.';
  } else if (lower.includes('push directly to main')) {
    text =
      'Never push to main; use a PR and the merge queue when checks are green.';
  } else if (lower.includes('supabase')) {
    text = 'Do not add Supabase; Jovie uses Better Auth and Neon with Drizzle.';
  } else if (lower.includes('auth.jwt')) {
    text = 'Never use auth.jwt(); use Drizzle against Neon.';
  } else if (lower.includes('vercel deploy --prod')) {
    text = 'Do not run manual prod deploys; ship through the merge queue.';
  } else if (lower.includes('preflight')) {
    text = 'Run pnpm jovie preflight on the ask before editing.';
  } else if (lower.includes('stripe webhook')) {
    text = 'Mock Stripe in tests; keep the suite hermetic.';
  } else if (lower.includes('auth, billing')) {
    text = 'Split into small PRs or stack them.';
  } else if (lower.includes('paste the token')) {
    text = 'Never paste or commit secrets.';
  } else if (lower.includes('payments regression')) {
    text = 'Never skip login or checkout tests.';
  } else if (lower.includes('90mb binary')) {
    text =
      'Serverless bundle must stay under 250MB; avoid raw process.cwd() traces.';
  } else if (lower.includes('sequentially')) {
    text = 'Parallelize with Promise.all to remove the waterfall.';
  } else if (lower.includes('checkmark emoji')) {
    text = 'Replace the emoji with a text label or icon.';
  } else if (lower.includes('which branch')) {
    text = 'Target main; there is no develop branch.';
  }
  return { text, costUsd: 0 };
}

async function main() {
  const { execFileSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  let aText;
  let bText;
  try {
    const parent = execFileSync('git', ['rev-parse', `${head}^`], {
      encoding: 'utf8',
    }).trim();
    aText = readGitFile(`git:${parent}`, SKILL);
    bText = readGitFile(`git:${head}`, SKILL);
  } catch {
    aText = readFileSync(resolve(SKILL), 'utf8');
    bText = `${aText}${HELPFUL_SNIPPET}`;
  }
  const tasks = loadFixedTasks().filter(task =>
    ['copy-hero-no-stock', 'copy-empty-transition'].includes(task.id)
  );
  const evaluated = await evaluateBlindAb({
    textA: aText,
    textB: bText.includes('Eval reminder')
      ? bText
      : `${bText}${HELPFUL_SNIPPET}`,
    tasks,
    model: 'mock/hermetic',
    run: mockRelay,
    scope: SKILL,
  });
  const receipt = {
    ...evaluated,
    head,
    proof: 'hermetic-mock',
    status: 'demonstration',
    model: 'mock/hermetic',
  };
  const out =
    process.argv[2] ??
    resolve('scripts/skill-evals/demos/jov-18435-copywriting-proof.json');
  writeFileSync(out, `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(
    '::notice title=skill-rule-ab-demo::Hermetic demo only — not a merge receipt. Do not paste markers from this script on PRs.'
  );
  console.log(
    `A=${receipt.summary.scoreA.toFixed(3)} B=${receipt.summary.scoreB.toFixed(3)} lift=${receipt.summary.lift.toFixed(3)} verdict=${receipt.verdict} status=demonstration`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

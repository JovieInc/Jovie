#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { decideCapyReview } from './lib/capy-review-gate.mjs';

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

const base = argValue('--base', 'origin/main');
const credits = argValue('--credits');
const author = argValue('--author', '');
const git = args => execFileSync('git', args, { encoding: 'utf8' });

const files = git(['diff', '--name-only', `${base}...HEAD`])
  .split('\n')
  .filter(Boolean);
const changedLines = git(['diff', '--numstat', `${base}...HEAD`])
  .split('\n')
  .filter(Boolean)
  .reduce((sum, line) => {
    const [added, removed] = line.split('\t');
    return sum + (Number(added) || 0) + (Number(removed) || 0);
  }, 0);

console.log(
  JSON.stringify(
    decideCapyReview({
      files,
      changedLines,
      author,
      credits: credits === undefined ? undefined : Number(credits),
    }),
    null,
    2
  )
);

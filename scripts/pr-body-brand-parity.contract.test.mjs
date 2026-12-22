import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import {
  describeHit,
  scanPullRequestText,
} from './anti-slop/brand-name-messages.mjs';
import { gate } from './pr-body-lint.mjs';

// Negative examples are built at runtime so the repo-wide ASR-036 scan never sees them as copy.
const bad = 'Jovie'.toLowerCase();
const shout = 'Jovie'.toUpperCase();
const misspelt = 'Jove' + 'e';
const agent = 'Jov' + 'i';
const files = [{ filename: 'scripts/x.test.mjs', status: 'added' }];
const head = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
const brandErrors = ({ title, body }) =>
  gate({ title, body, files }).errors.filter(e => e.startsWith('ASR-036 '));
/** CI's own entry point (Source Validation runs it); base == head reads no commits. */
const ciHits = ({ title, body }) =>
  scanPullRequestText({ title, body, base: head, head });

test('pr:open refuses the lowercase brand#NNNN reference CI rejected on #29305 and #29321', () => {
  const body = `Follows up ${bad}#29305 and the ${bad}#29321 repair.`;
  const errors = brandErrors({ title: 'fix(ci): x', body });
  assert.equal(errors.length, 2);
  assert.match(
    errors[0],
    new RegExp(`^ASR-036 PR body:1 casing "${bad}": fix: write "Jovie"`)
  );
  assert.deepEqual(
    brandErrors({
      title: 'fix(ci): x',
      body: 'Follows up JovieInc/Jovie#29305.',
    }),
    []
  );
});

test('the PR title is checked too, and a conventional-commit scope is not prose', () => {
  assert.equal(
    brandErrors({ title: `fix(ci): repair ${bad} lanes`, body: 'ok' }).length,
    1
  );
  assert.deepEqual(
    brandErrors({ title: `fix(${bad}): repair lanes`, body: 'ok' }),
    []
  );
});

test('pr:open and CI report the same ASR-036 hits for the same PR text (parity)', () => {
  const cases = [
    { title: 'fix(ci): x', body: `Follows up ${bad}#29305.` },
    {
      title: `feat(web): ${shout} banner`,
      body: `Visit ${bad}.com or ${misspelt}.`,
    },
    { title: 'chore(ci): x', body: `Ask ${agent} about the Jovie inbox.` },
    {
      title: 'docs: x',
      body: `\`${bad}#1\` in code and https://${bad}.com/x in a link.`,
    },
    {
      title: `fix(${bad}): clean`,
      body: 'JovieInc/Jovie#29305 and jov.ie are right.',
    },
  ];
  for (const pr of cases)
    assert.deepEqual(
      brandErrors(pr),
      ciHits(pr).map(describeHit),
      JSON.stringify(pr)
    );
  assert.ok(
    cases.some(pr => ciHits(pr).length > 0),
    'the parity cases include real hits'
  );
});

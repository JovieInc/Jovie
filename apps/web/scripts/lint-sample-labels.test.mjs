import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lintSampleLabels } from './lint-sample-labels.mjs';

let webRoot;

beforeEach(() => {
  webRoot = mkdtempSync(join(tmpdir(), 'sample-labels-'));
});

afterEach(() => rmSync(webRoot, { recursive: true, force: true }));

function fixture(file, text) {
  const path = join(webRoot, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function lint(...args) {
  const log = vi.fn();
  const error = vi.fn();
  const { code } = lintSampleLabels({
    webRoot,
    args: ['--json', ...args],
    log,
    error,
  });
  expect(log).toHaveBeenCalledTimes(1);
  return { code, hits: JSON.parse(log.mock.calls[0][0]).hits, error };
}

it('reports a mock Find me action even when an unrelated example label is nearby', () => {
  const file = 'components/marketing/Hero.tsx';
  fixture(
    file,
    `<section>
    <p>See an example profile below.</p>
    <button type='button'>Find me</button>
  </section>`
  );
  expect(lint()).toMatchObject({
    code: 0,
    hits: [{ file, line: 3, rule: 'unlabeled-sample-cta' }],
  });
  const strict = lint('--strict');
  expect(strict.code).toBe(1);
  expect(strict.error).toHaveBeenCalledOnce();
});

it('accepts the visible label inside the action and ignores stories and docs', () => {
  fixture(
    'components/marketing/Hero.tsx',
    '<button>Find me <span>EXAMPLE</span></button>'
  );
  fixture('components/marketing/Hero.stories.tsx', '<button>Find me</button>');
  fixture('docs/examples.tsx', '<button>Find me</button>');
  expect(lint('--strict')).toMatchObject({ code: 0, hits: [] });
});

it('scans homepage copy while allowing the known live lookup label', () => {
  const file = 'data/homepageMockCopy.ts';
  fixture(
    file,
    "export const copy = { action: 'Find me', placeholder: 'Search your name' };"
  );
  fixture(
    'data/homepageLaunchCopy.ts',
    "export const copy = { action: 'Find me' };"
  );
  expect(lint('--strict')).toMatchObject({
    code: 1,
    hits: [{ file, line: 1, rule: 'unlabeled-sample-cta' }],
  });
});

it('reports a placeholder action without flagging an ordinary search hint', () => {
  const file = 'components/marketing/Signup.tsx';
  fixture(
    file,
    `<input placeholder='Search your name' />
    <Button>Placeholder CTA</Button>`
  );
  expect(lint().hits).toEqual([
    { file, line: 2, rule: 'unlabeled-sample-cta' },
  ]);
});

it('reports pricing promises that omit opt-in and accepts qualified release email copy', () => {
  const file = 'data/marketingPricingPlans.ts';
  fixture(
    file,
    `export const bullets = [
    'Automated release emails',
    'Release notifications (email to your audience)',
    'Release emails to subscribers who opted in',
    'Audience email capture',
  ];`
  );
  expect(lint('--strict')).toMatchObject({
    code: 1,
    hits: [
      { file, line: 2, rule: 'unqualified-release-email' },
      { file, line: 3, rule: 'unqualified-release-email' },
    ],
  });
});

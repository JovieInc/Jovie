import assert from 'node:assert/strict';
import test from 'node:test';
import { gate } from './pr-body-lint.mjs';

// #29503's codesmith footer, with the signed tracking link replaced.
const CODESMITH_FOOTER = [
  '<!-- codesmith:footer -->',
  '---',
  '<a href="https://example.invalid/codesmith-track"><picture><source media="(prefers-color-scheme: dark)" srcset="https://example.invalid/dark.svg"><source media="(prefers-color-scheme: light)" srcset="https://example.invalid/light.svg"><img alt="Show it working" src="https://example.invalid/dark.png" width="140" height="28"></picture></a>',
  '<sup><a href="https://example.invalid/codesmith">Open in [code]smith</a></sup>',
  '<!-- codesmith:autofix:disabled -->',
  '<!-- /codesmith:footer -->',
].join('\n');

const placeholderErrors = body =>
  gate({
    title: 'chore: tidy',
    body,
    files: [{ filename: 'scripts/x.mjs' }],
  }).errors.filter(error => error.startsWith('placeholder:'));

test('a trailing codesmith footer is not fill-in text', () => {
  assert.deepEqual(
    placeholderErrors(`Ships the snapshot.\n\n${CODESMITH_FOOTER}`),
    []
  );
  assert.ok(
    placeholderErrors(
      `Ships the snapshot.\n\n<your summary here>\n\n${CODESMITH_FOOTER}`
    ).some(error => error.includes('<your summary here>'))
  );
  assert.ok(
    placeholderErrors(
      `Ships the snapshot.\n\n${CODESMITH_FOOTER.replace('<!-- /codesmith:footer -->', '')}`
    ).some(error => error.includes('<picture>'))
  );
  assert.ok(
    placeholderErrors(
      `Ships the snapshot.\n\n${CODESMITH_FOOTER}\n${CODESMITH_FOOTER}`
    ).some(error => error.includes('<picture>'))
  );
  assert.ok(
    placeholderErrors(
      `Ships the snapshot.\n\n${CODESMITH_FOOTER}\n<your summary here>`
    ).some(error => error.includes('<your summary here>'))
  );
});

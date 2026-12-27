import assert from 'node:assert/strict';
import test from 'node:test';
import { shipIntent } from './lib/auto-ready-provenance.mjs';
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

// Ordinary <picture> tags pass on their own (JOV-18086), so an unfilled field
// inside the footer shows whether the scan still reads it.
const UNFILLED_FOOTER = CODESMITH_FOOTER.replace(
  'Open in',
  '<your summary here>'
);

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
      `Ships the snapshot.\n\n${UNFILLED_FOOTER.replace('<!-- /codesmith:footer -->', '')}`
    ).some(error => error.includes('<your summary here>'))
  );
  assert.ok(
    placeholderErrors(
      `Ships the snapshot.\n\n${UNFILLED_FOOTER}\n${UNFILLED_FOOTER}`
    ).some(error => error.includes('<your summary here>'))
  );
  assert.ok(
    placeholderErrors(
      `Ships the snapshot.\n\n${CODESMITH_FOOTER}\n<your summary here>`
    ).some(error => error.includes('<your summary here>'))
  );
});

test('a park or on-green marker written after the footer is not refused (JOV-18084)', () => {
  const live = `Ships the snapshot.\n\n${CODESMITH_FOOTER}`;
  for (const flags of [{ park: true }, { onGreen: true }]) {
    const body = shipIntent(live, { cmd: 'update', number: '1', ...flags }, '');
    assert.ok(!body.trimEnd().endsWith('<!-- /codesmith:footer -->'));
    assert.deepEqual(placeholderErrors(body), []);
  }
  for (const text of [
    `<your summary here>\n\n${live}`,
    `${live}\n\n<your summary here>`,
  ]) {
    assert.deepEqual(
      placeholderErrors(shipIntent(text, { cmd: 'update', park: true }, '')),
      ['placeholder: replace <your summary here> with real content']
    );
  }
});

import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { inspectDigestCopy } from '../daily-changelog-copy-gate.mjs';

const { JSDOM } = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
)('jsdom');

afterEach(() => vi.unstubAllGlobals());

function textPage() {
  const { window } = new JSDOM('<body></body>');
  // jsdom has no layout engine. Give each text node a visible box.
  window.HTMLElement.prototype.getBoundingClientRect = () => ({
    width: 120,
    height: 20,
  });
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', window.document);
  vi.stubGlobal('getComputedStyle', () => ({ opacity: '1' }));
  return { evaluate: (callback, args) => callback(args) };
}

it('runs the route detector on individual headline, lead and bullet text before publication', async () => {
  const page = textPage();
  const clean = {
    summary: 'Claim page opens from /you and /u: Both addresses work.',
    bullets: ['Claim your name.'],
  };
  expect(await inspectDigestCopy(page, [clean])).toEqual([]);
  for (const story of [
    {
      summary:
        'Claim page opens from jov.ie/you and jov.ie/u: Both addresses work.',
    },
    { summary: 'New address: Your Name' },
  ]) {
    expect(await inspectDigestCopy(page, [story])).toMatchObject([
      { kind: 'placeholder-copy' },
    ]);
  }
  expect(
    await inspectDigestCopy(page, [{ ...clean, bullets: [{ text: 'TBD' }] }])
  ).toMatchObject([
    { kind: 'placeholder-copy' },
    { kind: 'copy-lint', rule: 'template-residue' },
  ]);
});

it('lints the joined headline and lead as they appear after editorial changes', async () => {
  const story = {
    entryId: 'claim',
    summary:
      'Claim page opens from jov.ie/you and jov.ie/u: Both addresses send visitors to the live claim form.',
  };
  const page = textPage();
  const headline = 'Claim page opens from /you and /u';
  const check = edit => inspectDigestCopy(page, [story], { claim: edit });
  expect(await check({ headline })).toMatchObject([
    { kind: 'copy-lint', rule: 'formulaic-range' },
  ]);
  expect(
    await check({ headline, lead: 'Both links open the claim form.' })
  ).toEqual([]);
});

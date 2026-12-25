import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { inspectDigestCopy } from '../daily-changelog-copy-gate.mjs';

const { JSDOM } = createRequire(
  new URL('../../../apps/web/package.json', import.meta.url)
)('jsdom');

afterEach(() => vi.unstubAllGlobals());

it('runs the route detector on individual headline, lead and bullet text before publication', async () => {
  const { window } = new JSDOM('<body></body>');
  // jsdom has no layout engine. Give each text node a visible box.
  window.HTMLElement.prototype.getBoundingClientRect = () => ({
    width: 120,
    height: 20,
  });
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', window.document);
  vi.stubGlobal('getComputedStyle', () => ({ opacity: '1' }));
  const page = { evaluate: (callback, args) => callback(args) };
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
    { ...clean, bullets: [{ text: 'TBD' }] },
  ]) {
    expect(await inspectDigestCopy(page, [story])).toMatchObject([
      { kind: 'placeholder-copy' },
    ]);
  }
});

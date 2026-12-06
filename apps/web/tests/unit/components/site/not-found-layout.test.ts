import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  resolve(
    __dirname,
    '../../../../components/marketing/artist-profile/ShellCtaButton.css'
  ),
  'utf8'
);

function rule(selector: string): string {
  const start = css.indexOf(`:where(${selector}) {`);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

describe('404 layout (no text on text)', () => {
  it('never pulls the headline copy up over the 404 numerals', () => {
    const copy = rule('.system-b-root-not-found-copy');
    expect(copy).not.toMatch(/margin-top:\s*calc\(.*\*\s*-1\)/);
    expect(copy).not.toMatch(/margin-top:\s*-/);
    expect(copy).not.toMatch(/(^|\s)top:\s*-/);
  });

  it('keeps the numerals in normal flow above the copy', () => {
    const wrap = rule('.system-b-root-not-found-code-wrap');
    expect(wrap).not.toMatch(/position:\s*absolute/);
    expect(wrap).toMatch(/margin-bottom/);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const strip = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ''
  );

describe('homepage chapter spacing', () => {
  it('drops every chapter headline the same distance under its eyebrow', () => {
    const chapters = strip('components/homepage/v3/chapters.css');
    // One token sets the gap; the profile split subtracts its copy column's
    // own 7rem drop so its headline lands where the releases one does.
    expect(strip('components/homepage/v3/stage.css')).toMatch(
      /--hv3-head-gap:\s*10rem;/
    );
    expect(chapters).toMatch(
      /\.hv3-centered\s*\{[^}]*padding-top:\s*var\(--hv3-head-gap\);/
    );
    expect(chapters).toMatch(
      /\.hv3-split > \.hv3-reveal\s*\{[^}]*padding-top:\s*7rem;/
    );
    expect(chapters).toMatch(
      /\.hv3-split\s*\{[^}]*padding:\s*calc\(var\(--hv3-head-gap\) - 7rem\)/
    );
  });
});

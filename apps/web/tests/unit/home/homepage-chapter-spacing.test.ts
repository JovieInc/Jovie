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
    // One token sets the gap; the profile and releases chapters both centre
    // their headline in .hv3-centered, so they land at the same drop.
    expect(strip('components/homepage/v3/stage.css')).toMatch(
      /--hv3-head-gap:\s*10rem;/
    );
    expect(chapters).toMatch(
      /\.hv3-centered\s*\{[^}]*padding-top:\s*var\(--hv3-head-gap\);/
    );
    expect(chapters).not.toMatch(/\.hv3-split\b/);
    const editorial = readFileSync(
      resolve(process.cwd(), 'components/homepage/HomepageEditorial.tsx'),
      'utf8'
    );
    expect(editorial.match(/className='hv3-centered'/g)).toHaveLength(2);
  });
});

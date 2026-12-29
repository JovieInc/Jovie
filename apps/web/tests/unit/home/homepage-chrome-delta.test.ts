import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = resolve(process.cwd());

function strip(path: string): string {
  return readFileSync(resolve(WEB_ROOT, path), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    ''
  );
}

describe('homepage chrome deltas (2026-11-30)', () => {
  it('pins the 28px mark and pill hero CTA', () => {
    expect(strip('app/(home)/home.css')).toMatch(
      /\[data-brand-mark-size="28"\][\s\S]*height:\s*1\.75rem/
    );
    expect(strip('components/homepage/v3/chapters.css')).toMatch(
      /\.hv3-btn\s*\{[^}]*border-radius:\s*var\(--radius-full\)/
    );
    expect(strip('components/homepage/v3/form.css')).toMatch(
      /\.hv3-form \.hv3-claim\s*\{[^}]*border-radius:\s*var\(--radius-full\)/
    );
    expect(strip('components/homepage/v3/form.css')).toMatch(
      /\.hv3-form \.hv3-claim button\s*\{[^}]*border-radius:\s*var\(--radius-full\)/
    );
    const formCss = strip('components/homepage/v3/form.css');
    for (const block of formCss.match(
      /waitlist-chip\s*\{[^}]*\}|\[data-slot="inline-subscribe"\][^{]*\{[^}]*\}/g
    ) ?? []) {
      expect(block).not.toMatch(/radius-full/);
    }
    // The logo is the name alone, so the chrome has no mark or name to hide.
    expect(strip('components/site/MarketingChrome.css')).not.toMatch(
      /logo|wordmark/i
    );
  });
});

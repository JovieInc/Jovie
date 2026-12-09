import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_ROOT = resolve(process.cwd());
const WAITLIST_LANDING = resolve(
  WEB_ROOT,
  'components/features/waitlist/WaitlistPublicLanding.tsx'
);
const FORM_CSS = resolve(WEB_ROOT, 'components/homepage/v3/form.css');

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('waitlist public landing marketing contract (JOV-17139)', () => {
  it('pins signup-closed split layout, OAuth sign-in, and chips waitlist form', () => {
    const source = read(WAITLIST_LANDING);
    expect(source).toContain("data-testid='waitlist-public-landing'");
    expect(source).toContain("signupClosed ? 'split' : 'stack'");
    expect(source).toContain("signupClosed ? 'default' : 'splash-b'");
    expect(source).toMatch(/oauthOnly/);
    expect(source).toMatch(/presentation=['"]chips['"]/);
    expect(source).toMatch(/waitlist-auth-form/);
    expect(source).toContain('components/homepage/v3/form.css');
  });

  it('styles chip waitlist controls on the auth waitlist surface', () => {
    const css = read(FORM_CSS);
    expect(css).toMatch(/\.waitlist-auth-form\s+\.waitlist-chip/);
    expect(css).toMatch(
      /\.waitlist-auth-form\s+\[data-slot="inline-subscribe"\]/
    );
  });
});

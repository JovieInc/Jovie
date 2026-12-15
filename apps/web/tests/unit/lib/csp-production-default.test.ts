import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression for the production CSP default (security audit JOVI-191 F1).
 * The toolbar relaxation must follow the shared predicate, not the absence
 * of an opt-out env var: production responses must never carry 'unsafe-eval'
 * or a vercel.live frame unless NEXT_ENABLE_TOOLBAR=1 is set explicitly.
 */
describe('production CSP default', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function scriptAndFrame(env: Record<string, string>) {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const { buildContentSecurityPolicy } = await import(
      '@/lib/security/content-security-policy'
    );
    const csp = buildContentSecurityPolicy({ nonce: 'n', isDev: false });
    return {
      scriptSrc: csp.split('; ').find(s => s.startsWith('script-src')),
      frameSrc: csp.split('; ').find(s => s.startsWith('frame-src')),
    };
  }

  it('omits unsafe-eval and vercel.live when nothing opts the toolbar in', async () => {
    const { scriptSrc, frameSrc } = await scriptAndFrame({
      VERCEL_ENV: 'production',
    });
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(frameSrc).not.toContain('vercel.live');
  });

  it('omits the relaxation in local dev too (toolbar plugin is off there)', async () => {
    const { scriptSrc, frameSrc } = await scriptAndFrame({
      NODE_ENV: 'development',
    });
    expect(scriptSrc).not.toContain("'unsafe-eval'");
    expect(frameSrc).not.toContain('vercel.live');
  });

  it('keeps the relaxation on preview, where the toolbar plugin is enabled', async () => {
    const { scriptSrc, frameSrc } = await scriptAndFrame({
      VERCEL_ENV: 'preview',
    });
    expect(scriptSrc).toContain("'unsafe-eval'");
    expect(frameSrc).toContain('https://vercel.live');
  });

  it('honors the explicit opt-in even outside preview', async () => {
    const { scriptSrc } = await scriptAndFrame({
      VERCEL_ENV: 'production',
      NEXT_ENABLE_TOOLBAR: '1',
    });
    expect(scriptSrc).toContain("'unsafe-eval'");
  });

  it('still allows the E2E test relaxation independently of the toolbar', async () => {
    const { buildContentSecurityPolicy } = await import(
      '@/lib/security/content-security-policy'
    );
    const csp = buildContentSecurityPolicy({
      nonce: 'n',
      isDev: false,
      allowTestRuntimeRelaxations: true,
    });
    expect(csp).toContain("'unsafe-eval'");
  });
});

import { describe, expect, it, vi } from 'vitest';
import { validateProductionRobots } from '@/lib/seo/ratchet';

vi.mock('@jovie/ui', () => ({}));
vi.mock('@/components/marketing', () => ({}));
vi.mock('@/app/app/(shell)/admin/ops/HudDashboardClient', () => ({}));
vi.mock('@/lib/admin/founder-funnel', () => ({}));
vi.mock('@/lib/admin/page-access', () => ({}));
vi.mock('@/lib/auth/hud', () => ({}));
vi.mock('@/lib/hud/metrics', () => ({}));
vi.mock('@/lib/ovie/certifications/golden-path-funnel.server', () => ({}));
vi.mock('@/lib/ovie/privacy-lock/server', () => ({}));
vi.mock('@/lib/db', () => ({}));

describe('public surface guardrails', () => {
  it('keeps production robots disallows scoped to safe namespaces', async () => {
    vi.resetModules();
    vi.doMock('@/constants/app', () => ({
      BASE_URL: 'https://jov.ie',
    }));
    vi.doMock('@/lib/env-server', () => ({
      env: {
        VERCEL_ENV: 'production',
      },
    }));

    const { default: robots } = await import('../../../app/robots');
    const metadata = robots();
    const rules = Array.isArray(metadata.rules) ? metadata.rules : [];
    const wildcardRule = rules.find(rule => rule.userAgent === '*');

    expect(wildcardRule?.disallow).toEqual(
      expect.arrayContaining([
        '/app/',
        '/api/',
        '/out/',
        '/investor-portal$',
        '/investor-portal/',
        '/investors$',
        '/investors/',
        '/pitch$',
        '/pitch/',
        '/Jovie-Pitch-Deck.pdf$',
        '/engineering/preview/',
      ])
    );
    // Every crawler rule carries the investor disallows, AI crawlers included.
    for (const rule of rules) {
      expect(rule.disallow).toEqual(
        expect.arrayContaining(['/investor-portal/', '/pitch/', '/investors/'])
      );
    }
    // Unanchored prefixes would block profile handles like /pitchfork.
    expect(wildcardRule?.disallow).not.toEqual(
      expect.arrayContaining([
        '/investor-portal',
        '/investors',
        '/pitch',
        '/demo',
        '/sandbox',
        '/spinner-test',
        '/sentry-example-page',
        '/ui',
        '/hud',
      ])
    );
  });

  describe('robots() VERCEL_ENV branch matrix — fail-safe default', () => {
    async function getRobotsMeta(vercelEnv: string | undefined) {
      vi.resetModules();
      vi.doMock('@/constants/app', () => ({ BASE_URL: 'https://jov.ie' }));
      vi.doMock('@/lib/env-server', () => ({
        env: { VERCEL_ENV: vercelEnv },
      }));
      const { default: robots } = await import('../../../app/robots');
      return robots();
    }

    it('VERCEL_ENV=production → allow-rules (sitemap present)', async () => {
      const meta = await getRobotsMeta('production');
      const rules = Array.isArray(meta.rules) ? meta.rules : [];
      const wildcard = rules.find(r => r.userAgent === '*');
      expect(wildcard?.allow).toBe('/');
      expect(meta.sitemap).toBeTruthy();
    });

    it('VERCEL_ENV=preview → Disallow: / (block all)', async () => {
      const meta = await getRobotsMeta('preview');
      const rules = Array.isArray(meta.rules) ? meta.rules : [];
      const wildcard = rules.find(r => r.userAgent === '*');
      expect(wildcard?.disallow).toBe('/');
      expect(wildcard?.allow).toBeUndefined();
    });

    it('VERCEL_ENV=development → Disallow: / (block all)', async () => {
      const meta = await getRobotsMeta('development');
      const rules = Array.isArray(meta.rules) ? meta.rules : [];
      const wildcard = rules.find(r => r.userAgent === '*');
      expect(wildcard?.disallow).toBe('/');
      expect(wildcard?.allow).toBeUndefined();
    });

    it('VERCEL_ENV="" (empty) → allow-rules (fail-safe: empty ≠ preview)', async () => {
      const meta = await getRobotsMeta('');
      const rules = Array.isArray(meta.rules) ? meta.rules : [];
      const wildcard = rules.find(r => r.userAgent === '*');
      expect(wildcard?.allow).toBe('/');
    });

    it('VERCEL_ENV=undefined → allow-rules (fail-safe: missing ≠ preview)', async () => {
      const meta = await getRobotsMeta(undefined);
      const rules = Array.isArray(meta.rules) ? meta.rules : [];
      const wildcard = rules.find(r => r.userAgent === '*');
      expect(wildcard?.allow).toBe('/');
    });
  });

  describe('AEO ratchet — AI crawler allow rules (JOV-11044)', () => {
    async function getProductionRobots() {
      vi.resetModules();
      vi.doMock('@/constants/app', () => ({ BASE_URL: 'https://jov.ie' }));
      vi.doMock('@/lib/env-server', () => ({
        env: { VERCEL_ENV: 'production' },
      }));
      const { default: robots } = await import('../../../app/robots');
      return robots();
    }

    it('production robots config passes SEO/AEO ratchet (JOV-11044)', async () => {
      const meta = await getProductionRobots();
      const issues = validateProductionRobots(meta);

      expect(
        issues,
        issues
          .map(issue => `${issue.message}\n  ↳ ${issue.remediation}`)
          .join('\n')
      ).toEqual([]);
    });
  });

  it('marks sensitive utility and investor routes as noindex', async () => {
    // Earlier cases in this file stub `@/constants/app` with only BASE_URL.
    // That mock stays installed for later imports, so route modules must load
    // against the real constants.
    vi.doUnmock('@/constants/app');
    vi.doUnmock('@/lib/env-server');
    vi.resetModules();

    const modules = await Promise.all([
      import('../../../app/demo/layout'),
      import('../../../app/ui/layout'),
      import('../../../app/sandbox/page'),
      import('../../../app/spinner-test/page'),
      import('../../../app/sentry-example-page/layout'),
      import('../../../app/hud/page'),
      import('../../../app/investor-portal/layout'),
      import('../../../app/investor-portal/respond/page'),
      import('../../../app/(marketing)/ai/page'),
      import('../../../app/(marketing)/engineering/preview/page'),
      import('../../../app/(marketing)/engineering/preview/[slug]/page'),
    ]);

    for (const routeModule of modules) {
      expect(routeModule.metadata).toMatchObject({
        robots: {
          index: false,
          follow: false,
          googleBot: {
            index: false,
            follow: false,
          },
        },
      });
    }
  }, 60_000);
});

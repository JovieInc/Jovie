import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  bespokeChrome,
  checkPublicHeader,
  publicHeaderIds,
  scanPublicHeader,
} from './public-header.mjs';
import { evaluateRatchet } from './ratchet.mjs';

const PAGE = 'apps/web/app/(marketing)/integrations/page.tsx';

/** Seeded break s01a (prod audit 2026-11-28): a hand-written site header. */
export const SEED_S01A = `import Link from 'next/link';
import { BrandLogo } from '@/components/atoms/BrandLogo';

export default function IntegrationsPage() {
  return (
    <>
      <header className='flex items-center justify-between px-6 py-4'>
        <Link href='/'>
          <BrandLogo size='sm' />
        </Link>
        <nav className='flex gap-6 text-sm'>
          <Link href='/pricing'>Pricing</Link>
          <Link href='/blog'>Blog</Link>
          <Link href='/signin'>Sign in</Link>
        </nav>
      </header>
      <main>Integrations</main>
    </>
  );
}
`;

describe('public header chrome', () => {
  it('flags a bespoke header and site nav', () => {
    assert.deepEqual(bespokeChrome(SEED_S01A), [
      'bespoke-header',
      'bespoke-nav',
    ]);
    assert.deepEqual(publicHeaderIds(SEED_S01A, PAGE), [
      `bespoke-header:${PAGE}#1`,
      `bespoke-nav:${PAGE}#1`,
    ]);
  });

  it('flags ARIA landmarks, and passes in-page aids and divs', () => {
    assert.deepEqual(
      bespokeChrome(
        [
          "<div role='banner' />",
          '<div role={"navigation"} />',
          "<nav aria-label='Breadcrumb' />",
          "<nav aria-label={'Pagination'} />",
          "<nav aria-label='On this page'>x</nav>",
          "<div className='mb-8'><h1>Title</h1></div>",
          '<PublicPageShell />',
        ].join('\n')
      ),
      ['bespoke-header', 'bespoke-nav']
    );
  });

  it('counts per kind and skips the chrome owners', () => {
    const two = '<><header /><header>x</header><nav /></>';
    assert.deepEqual(publicHeaderIds(two, PAGE), [
      `bespoke-header:${PAGE}#1`,
      `bespoke-header:${PAGE}#2`,
      `bespoke-nav:${PAGE}#1`,
    ]);
    assert.deepEqual(
      publicHeaderIds(two, 'apps/web/components/site/MarketingFooter.tsx'),
      []
    );
    assert.deepEqual(publicHeaderIds('<div>no chrome</div>', PAGE), []);
  });

  it('matches the shrink-only baseline', () => {
    assert.deepEqual(checkPublicHeader().failures, []);
  });

  it('seed s01a fails against the baseline', () => {
    const live = scanPublicHeader();
    assert.ok(!live.some(id => id.includes('/integrations/page.tsx')));
    const seeded = [...live, ...publicHeaderIds(SEED_S01A, PAGE)].sort();
    const errors = evaluateRatchet({
      current: seeded,
      recorded: live,
      ancestor: live,
    });
    assert.equal(errors.length, 2);
    assert.match(errors[0], new RegExp(`bespoke-header:.*integrations`));
    assert.match(errors[1], /new violations are not allowed \(2\)/);
  });

  it('deliberate red: a baseline missing a live id fails', () => {
    const live = scanPublicHeader();
    const result = checkPublicHeader(undefined, live.slice(1));
    assert.ok(result.failures.length > 0);
    assert.match(result.failures.join('\n'), /PublicPageShell/);
  });
});

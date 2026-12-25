import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { DEFAULT_HOME_SPEC } from '@/lib/content-records/marketing-page';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomepageSpecSections } from './HomepageSpecSections';

vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));

describe('HomepageSpecSections', () => {
  function slottedSpec() {
    const spec = structuredClone(DEFAULT_HOME_SPEC);
    const [hero, split, gallery, cta] = spec.sections;
    if (
      hero?.section !== 'hero' ||
      split?.section !== 'feature-split' ||
      gallery?.section !== 'product-gallery' ||
      cta?.section !== 'cta'
    ) {
      throw new Error('default order changed');
    }
    hero.copy.subhead = 'Spec subhead.';
    hero.copy.primaryAction = 'Ask In';
    split.copy.headline = 'Spec profile headline.';
    gallery.copy.headline = 'Spec gallery headline.';
    cta.copy.headline = 'Spec close headline.';
    return spec;
  }

  it('fills copy slots from the spec and keeps the locked headline and claim action', () => {
    const spec = slottedSpec();
    render(<HomepageSpecSections sections={spec.sections} />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Make your work easy to find.',
      })
    ).toBeTruthy();
    expect(screen.getByText('Spec subhead.')).toBeTruthy();
    // The release, profile and audience copy is locked to the homepage.
    expect(screen.queryByText('Spec profile headline.')).toBeNull();
    expect(screen.queryByText('Spec gallery headline.')).toBeNull();
    const claim = getClaimProfileIntent();
    expect(screen.queryByRole('link', { name: 'Ask In' })).toBeNull();
    expect(
      screen.getAllByRole('link', { name: claim.label }).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText('Spec close headline.')).toBeNull();
    expect(
      screen.getAllByRole('heading', { level: 2 }).map(node => node.textContent)
    ).toEqual([
      'Every release, ready on day one.',
      'One name. Found everywhere.',
      'Watch your audience grow.',
      'Claim your Jovie profile.',
    ]);
    expect(
      screen.getByText('See how many people you have, and how many are new.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Start with the handle people type to find you.')
    ).toBeInTheDocument();
  });

  it('fills the invitation slots while public signup is closed', () => {
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    try {
      const spec = slottedSpec();
      render(<HomepageSpecSections sections={spec.sections} />);
      expect(screen.getByRole('link', { name: 'Ask In' })).toBeTruthy();
      expect(screen.queryByText('Spec close headline.')).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('renders sections in spec order', async () => {
    const spec = structuredClone(DEFAULT_HOME_SPEC);
    const { container } = render(
      <HomepageSpecSections sections={[spec.sections[0]!, spec.sections[3]!]} />
    );
    const headings = [...container.querySelectorAll('h1, h2')].map(
      node => node.tagName
    );
    expect(headings).toEqual(['H1', 'H2', 'H2', 'H2', 'H2']);
    expect(container.querySelector('#request-invite')).toContainElement(
      screen.getByTestId('homepage-claim-entry')
    );
    await expectNoA11yViolations(container);
  });

  it('renders the full code-default spec with no axe violations', async () => {
    const { container } = render(
      <HomepageSpecSections sections={DEFAULT_HOME_SPEC.sections} />
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it('renders no drawn app shell: no fixture palette or mock product UI', () => {
    const { container } = render(
      <HomepageSpecSections sections={DEFAULT_HOME_SPEC.sections} />
    );
    expect(container.querySelector('[data-hv3-palette]')).toBeNull();
    expect(container.querySelector('[data-hv3-query]')).toBeNull();
  });
});

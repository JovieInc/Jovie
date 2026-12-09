import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  HOMEPAGE_EDITORIAL_COPY,
  HOMEPAGE_INVITE_ANCHOR,
} from '@/data/homepageEditorialCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { getHomepageOfferLine } from '@/lib/billing/offer-truth';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

// Per-chapter rendered-state and accessibility coverage. The page-level copy,
// route and imagery contract lives in tests/unit/home/homepage-contract.test.tsx.
vi.mock('@/components/atoms/InvisibleTurnstile', () => ({
  InvisibleTurnstile: () => null,
  isTurnstileClientBypassed: () => true,
  isTurnstileClientConfigured: () => false,
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));
vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, ...rest } = props;
    void fill;
    void priority;
    void quality;
    return <img alt='' {...rest} />;
  },
}));

import {
  HomepageInviteClose,
  HomepageProfileChapter,
  HomepageReleasesChapter,
  HomepageStoryHero,
} from './HomepageEditorial';

const COPY = HOMEPAGE_EDITORIAL_COPY;

describe('HomepageEditorial chapters', () => {
  it('keys the shared-file sections to the stylesheet accent map', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'components/homepage/v3/stage.css'),
      'utf8'
    );
    const hero = render(<HomepageStoryHero />);
    expect(hero.getByTestId('marketing-section-hero')).toHaveAttribute(
      'data-accent',
      'ion'
    );
    hero.unmount();
    const releases = render(<HomepageReleasesChapter />);
    expect(
      releases.getByTestId('marketing-section-product-gallery')
    ).toHaveAttribute('data-pen-section', 'releases');
    expect(css).toMatch(
      /\.hv3\[data-pen-section="releases"\]\s*\{\s*--hv3-accent:\s*var\(--color-accent-purple\)/
    );
    releases.unmount();
    const profile = render(<HomepageProfileChapter />);
    expect(
      profile.getByTestId('marketing-section-feature-split')
    ).toHaveAttribute('data-pen-section', 'profile');
    expect(css).toMatch(
      /\.hv3\[data-pen-section="profile"\]\s*\{\s*--hv3-accent:\s*var\(--color-accent-pink\)/
    );
  });

  it('renders the hero as one labelled section with the locked headline and two actions', async () => {
    const { container } = render(<HomepageStoryHero />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('aria-labelledby', 'home-hero-heading');
    expect(
      screen.getByRole('heading', { level: 1, name: COPY.hero.headline })
    ).toHaveAttribute('id', 'home-hero-heading');
    expect(screen.getByTestId('homepage-primary-cta')).toHaveAttribute(
      'href',
      getClaimProfileIntent().href
    );
    expect(screen.getByTestId('homepage-hero-live-profile')).toHaveAttribute(
      'href',
      COPY.hero.secondaryHref
    );
    expect(
      screen.getByRole('img', { name: COPY.hero.windowLabel })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows the selected release page beside the app, with no label across the list', () => {
    const { container } = render(<HomepageStoryHero />);

    const page = container.querySelector('.hv3-lift--page');
    expect(page).toHaveAttribute('aria-hidden', 'true');
    // Tim 2026-11-29: real captures only. The window is Tim's releases and
    // the page is his real release page, never a drawn replica.
    const desktopCapture = container.querySelector(
      '.hv3-window [data-real-capture="releases"]'
    );
    const phoneCapture = page?.querySelector(
      '[data-real-capture="releasePage"]'
    );
    expect(desktopCapture).toHaveAttribute(
      'sizes',
      '(min-width: 1024px) 70vw, 100vw'
    );
    expect(phoneCapture).toHaveAttribute('width', '400');
    expect(phoneCapture).not.toHaveAttribute('sizes');
    expect(
      container.querySelector('.hv3-stage--hero [data-hv3-callout]')
    ).toBeNull();
    expect(container.querySelector('.hv3-lift--inspector')).toBeNull();
  });

  it('indexes every chapter and reaches the hero actions by keyboard', async () => {
    const user = userEvent.setup();
    render(<HomepageStoryHero />);

    const index = screen.getByRole('navigation', { name: COPY.chaptersLabel });
    expect(
      within(index)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual([
      '#feature-split',
      '#product-gallery',
      `#${HOMEPAGE_INVITE_ANCHOR}`,
    ]);

    await user.tab();
    expect(screen.getByTestId('homepage-primary-cta')).toHaveFocus();
    await user.tab();
    expect(screen.getByTestId('homepage-hero-live-profile')).toHaveFocus();
  });

  it('renders the profile chapter with its rows as a description list', async () => {
    const { container } = render(<HomepageProfileChapter />);

    expect(
      screen.getByRole('heading', { level: 2, name: COPY.profile.headline })
    ).toBeInTheDocument();
    for (const row of COPY.profile.rows) {
      expect(screen.getByText(row.label).tagName).toBe('DT');
      expect(screen.getByText(row.value).tagName).toBe('DD');
    }
    await expectNoA11yViolations(container);
  });

  it('renders the releases chapter with labelled product imagery and captions', async () => {
    const { container } = render(<HomepageReleasesChapter />);

    expect(
      screen.getByRole('heading', { level: 2, name: COPY.releases.headline })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: COPY.releases.catalogLabel })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: COPY.releases.releasePageLabel })
    ).toBeInTheDocument();
    // Three captions under the h2; the imagery is real captures, not markup.
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3);
    expect(container.querySelectorAll('[data-real-capture]')).toHaveLength(2);
    await expectNoA11yViolations(container);
  });

  it('closes on the claim action and the three numbered steps', async () => {
    const { container } = render(<HomepageInviteClose />);

    const section = screen.getByTestId('marketing-section-cta');
    expect(section).toHaveAttribute('id', HOMEPAGE_INVITE_ANCHOR);
    const claim = getClaimProfileIntent();
    expect(
      within(section).getByRole('button', { name: claim.label })
    ).toHaveAttribute('type', 'submit');
    expect(
      within(section).getByRole('textbox', { name: 'Your handle' })
    ).toHaveAttribute('name', 'handle');
    expect(within(section).getByTestId('homepage-claim-entry')).toHaveAttribute(
      'action',
      claim.href
    );
    // The bar is the prefix, the handle field and the button. The hidden
    // starter prompt sits bare in the form, with no box to take flex space
    // (staging, 2026-11-29: an empty wrapper took a third of the bar).
    const form = within(section).getByTestId('homepage-claim-entry');
    const hidden = form.querySelector('input[type="hidden"]');
    expect(hidden?.parentElement).toBe(form);
    expect(form).toHaveTextContent('jov.ie/');
    // JOV-10127: native pattern rejects display-name handle= (Taylor Swift)
    // and must compile under unicodeSets(v) (Seer: unescaped `-` fails).
    const handleInput = within(section).getByRole('textbox', {
      name: 'Your handle',
    });
    const pattern = handleInput.getAttribute('pattern');
    expect(pattern).toBe('[A-Za-z0-9._\\-]{3,30}');
    expect(() => new RegExp(`^(?:${pattern})$`, 'v')).not.toThrow();
    const handlePattern = new RegExp(`^(?:${pattern})$`, 'v');
    expect(handlePattern.test('lunaharbor')).toBe(true);
    expect(handlePattern.test('a-b')).toBe(true);
    expect(handlePattern.test('Taylor Swift')).toBe(false);
    expect(handleInput).toHaveAttribute(
      'placeholder',
      COPY.claim.handlePlaceholder
    );
    expect(
      within(section).queryByTestId('waitlist-role-form')
    ).not.toBeInTheDocument();
    const steps = within(section).getAllByRole('listitem');
    expect(steps).toHaveLength(COPY.claim.steps.length);
    expect(steps[0]).toHaveTextContent(`01${COPY.claim.steps[0].title}`);
    await expectNoA11yViolations(container);
  });

  it('keeps typed handle and keyboard focus through rerender and offline editing', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<HomepageInviteClose />);
    const handle = screen.getByRole('textbox', {
      name: COPY.claim.handleLabel,
    });
    await user.click(handle);
    await user.type(handle, 'myhandle');
    rerender(<HomepageInviteClose />);
    expect(handle).toHaveValue('myhandle');
    expect(handle).toHaveFocus();
    await user.keyboard('{Escape}');
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await user.type(handle, '-offline');
    } finally {
      offline.mockRestore();
    }
    expect(handle).toHaveValue('myhandle-offline');
    await user.tab();
    expect(
      screen.getByRole('button', { name: getClaimProfileIntent().label })
    ).toHaveFocus();
  });

  it('closes on the invite form only while public signup is closed', async () => {
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    try {
      const { container } = render(<HomepageInviteClose />);
      const section = screen.getByTestId('marketing-section-cta');
      expect(
        screen.getAllByRole('button', { name: COPY.invite.action }).length
      ).toBeGreaterThan(0);
      const steps = within(section).getAllByRole('listitem');
      expect(steps).toHaveLength(COPY.invite.steps.length);
      expect(steps[0]).toHaveTextContent(`01${COPY.invite.steps[0].title}`);
      await expectNoA11yViolations(container);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('states the offer under the hero actions and the claim close while signup is open', () => {
    render(<HomepageStoryHero />);
    render(<HomepageInviteClose />);
    const offers = screen.getAllByTestId('homepage-offer-line');
    expect(offers).toHaveLength(2);
    for (const offer of offers) {
      expect(offer).toHaveTextContent(getHomepageOfferLine());
    }
  });

  it('drops the offer line while public signup is closed', () => {
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    try {
      render(<HomepageStoryHero />);
      render(<HomepageInviteClose />);
      expect(screen.queryByTestId('homepage-offer-line')).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('wraps long caller copy without dropping any of it', async () => {
    const headline =
      'One name that every listener, promoter, label and playlist editor finds the same way, everywhere.';
    const body =
      'Your profile at jov.ie leads with what matters now: your latest release, your links, the shows you have coming up and a way for listeners to get updates. '.repeat(
        2
      );
    const { container } = render(
      <HomepageProfileChapter copy={{ headline, body }} />
    );

    expect(
      screen.getByRole('heading', { level: 2, name: headline })
    ).toHaveClass('text-balance');
    expect(screen.getByText(body.trim())).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders the hero and a translated chapter in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <HomepageStoryHero
          copy={{ ...COPY.hero, subhead: 'ملفك وكل إصدار ورابط لكل منصة.' }}
        />
        <HomepageProfileChapter
          copy={{
            headline: 'اسم واحد. في كل مكان.',
            body: 'ملفك يقود بالجديد.',
          }}
        />
      </div>
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'اسم واحد. في كل مكان.' })
    ).toBeInTheDocument();
    expect(
      screen.getByText('ملفك وكل إصدار ورابط لكل منصة.')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('enters /start by default and keeps the invitation action only while public signup is closed', async () => {
    const claim = getClaimProfileIntent();
    const open = render(<HomepageStoryHero />);
    const start = screen.getByTestId('homepage-primary-cta');
    expect(start).toHaveAttribute('href', claim.href);
    expect(claim.href).toContain('/start?starter_prompt=');
    expect(start).toHaveAttribute('data-primary-action', 'true');
    expect(start).toHaveTextContent(claim.label);
    // The note describes the invitation form, so it leaves with that action.
    expect(screen.queryByText(COPY.hero.note)).not.toBeInTheDocument();
    expect(screen.getByTestId('homepage-hero-live-profile')).toHaveAttribute(
      'href',
      COPY.hero.secondaryHref
    );
    await expectNoA11yViolations(open.container);
    open.unmount();

    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    try {
      render(<HomepageStoryHero />);
      const invite = screen.getByTestId('homepage-primary-cta');
      expect(invite).toHaveAttribute('href', COPY.hero.primaryHref);
      expect(invite).toHaveTextContent(COPY.hero.primaryAction);
      expect(screen.getByText(COPY.hero.note)).toBeInTheDocument();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('describes the available links without promising a service count', () => {
    render(<HomepageReleasesChapter />);
    const releaseChapter = screen.getByTestId(
      'marketing-section-product-gallery'
    );

    expect(
      within(releaseChapter).getByText(COPY.releases.captions.services.body)
    ).toBeInTheDocument();
    expect(releaseChapter).not.toHaveTextContent(
      /\b\d+\+? (?:supported )?streaming services\b/i
    );
  });
});

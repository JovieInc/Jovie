import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DownloadPage from '@/app/(marketing)/download/page';
import { MarketingFooterCta } from '@/components/site/MarketingFooterCta';
import { MarketingTerminalCta } from '@/components/site/MarketingTerminalCta';
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

const { postJsonBeacon } = vi.hoisted(() => ({ postJsonBeacon: vi.fn() }));
vi.mock('@/lib/tracking/json-beacon', () => ({ postJsonBeacon }));

const { MarketingClickBeacon } = await import('./MarketingClickBeacon');

const gtag = vi.fn();

/** Clicks and reports whether the browser would still follow the link. */
function clickKeepsNavigation(target: Element): boolean {
  let kept = false;
  const stop = (event: Event) => {
    kept = !event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener('click', stop, { capture: true, once: true });
  fireEvent.click(target);
  return kept;
}

function terminalCta(event?: string) {
  return (
    <MarketingTerminalCta
      title='Start here'
      ctaLabel='Claim your profile'
      ctaHref='/start'
      secondaryLabel='See pricing'
      secondaryHref='/pricing'
      ctaAnalyticsEvent={event}
      ctaAnalyticsSource='artist-profiles-final-cta'
      testId='terminal-cta'
      penContractId={MARKETING_PEN_CONTRACT_IDS.shell.finalCta}
    />
  );
}

describe('MarketingClickBeacon', () => {
  beforeEach(() => {
    Object.assign(globalThis.window, { gtag });
  });

  afterEach(() => {
    cleanup();
    gtag.mockClear();
    postJsonBeacon.mockClear();
    Reflect.deleteProperty(globalThis.window, 'gtag');
  });

  it('counts one click on the download hero button, its icon and its text', () => {
    render(
      <StrictMode>
        <MarketingClickBeacon />
        <DownloadPage />
      </StrictMode>
    );
    const hero = document.querySelector(
      '[data-analytics-source="download_page_hero"]'
    );
    const icon = hero?.querySelector('svg path');
    if (!hero || !icon) throw new Error('download hero button or icon missing');

    for (const [index, target] of [hero, icon].entries()) {
      expect(clickKeepsNavigation(target)).toBe(true);
      expect(gtag).toHaveBeenCalledTimes(index + 1);
      expect(gtag).toHaveBeenLastCalledWith(
        'event',
        'download_mac_dmg',
        expect.objectContaining({ cta_location: 'download_page_hero' })
      );
    }
  });

  it('counts one click on the footer button', () => {
    render(
      <>
        <MarketingClickBeacon />
        <MarketingFooterCta
          ctaLabel='Download for Mac'
          ctaHref='/api/desktop/download'
          ctaAnalyticsEvent='download_mac_dmg'
          ctaAnalyticsSource='download_page_footer'
        />
      </>
    );
    expect(clickKeepsNavigation(screen.getByRole('link'))).toBe(true);
    expect(gtag).toHaveBeenCalledOnce();
    expect(gtag).toHaveBeenCalledWith(
      'event',
      'download_mac_dmg',
      expect.objectContaining({ cta_location: 'download_page_footer' })
    );
  });

  it('counts the terminal button once and ignores its unnamed second link', () => {
    render(
      <>
        <MarketingClickBeacon />
        {terminalCta('landing_cta_claim_profile')}
      </>
    );
    clickKeepsNavigation(screen.getByRole('link', { name: /See pricing/ }));
    expect(gtag).not.toHaveBeenCalled();

    const claim = screen.getByRole('link', { name: 'Claim your profile' });
    expect(clickKeepsNavigation(claim)).toBe(true);
    expect(gtag).toHaveBeenCalledOnce();
    expect(gtag).toHaveBeenCalledWith(
      'event',
      'landing_cta_claim_profile',
      expect.objectContaining({ cta_location: 'artist-profiles-final-cta' })
    );
  });

  it('sends nothing for a button with no event name', () => {
    render(
      <>
        <MarketingClickBeacon />
        {terminalCta()}
      </>
    );
    clickKeepsNavigation(
      screen.getByRole('link', { name: 'Claim your profile' })
    );
    expect(gtag).not.toHaveBeenCalled();
  });

  it.each([
    'about_footer_cta_start',
    'ai_footer_cta_pricing',
    'cli_install_cta',
    'download_mac_dmg',
    'landing_cta_claim_profile',
  ])('never counts %s as a signup funnel step', event => {
    render(
      <>
        <MarketingClickBeacon />
        {terminalCta(event)}
      </>
    );
    clickKeepsNavigation(
      screen.getByRole('link', { name: 'Claim your profile' })
    );
    expect(gtag).toHaveBeenCalledOnce();
    expect(postJsonBeacon).not.toHaveBeenCalled();
  });

  it('leaves the link working when Google Analytics is absent', () => {
    Reflect.deleteProperty(globalThis.window, 'gtag');
    render(
      <>
        <MarketingClickBeacon />
        {terminalCta('landing_cta_claim_profile')}
      </>
    );
    expect(
      clickKeepsNavigation(
        screen.getByRole('link', { name: 'Claim your profile' })
      )
    ).toBe(true);
  });

  it('renders nothing and stops counting after unmount', async () => {
    const { container, unmount } = render(<MarketingClickBeacon />);
    expect(container).toBeEmptyDOMElement();
    await expectNoA11yViolations(container);
    unmount();

    render(terminalCta('landing_cta_claim_profile'));
    clickKeepsNavigation(
      screen.getByRole('link', { name: 'Claim your profile' })
    );
    expect(gtag).not.toHaveBeenCalled();
  });
});

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DSP_LINKS_COPY } from '@/data/dspLinksCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { DspLinksLanding } from './DspLinksLanding';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/image', () => ({
  default: (props: { readonly alt?: string; readonly src?: unknown }) => (
    <img
      alt={props.alt ?? ''}
      src={typeof props.src === 'string' ? props.src : ''}
    />
  ),
}));

describe('DspLinksLanding', () => {
  it('opens on the found Spotify, Apple and Deezer rows', () => {
    render(<DspLinksLanding />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/app/(marketing)/product/dsp-links/DspLinksLanding.tsx'
    );
    expect(
      screen.getByRole('heading', { level: 1, name: DSP_LINKS_COPY.headline })
    ).toBeVisible();
    expect(within(hero).getByText(DSP_LINKS_COPY.support)).toBeVisible();

    const shot = within(hero).getByRole('img', {
      name: DSP_LINKS_COPY.shots.found.alt,
    });
    expect(shot).toHaveAttribute('src', DSP_LINKS_COPY.shots.found.src);
    expect(within(hero).getByTestId('dsp-links')).toContainElement(shot);

    const panel = screen.getByTestId('dsp-links-panel');
    expect(panel.closest('[data-hero-kind="panel"]')).not.toBeNull();

    const claim = getClaimProfileIntent();
    expect(
      within(hero).getByRole('link', { name: claim.label })
    ).toHaveAttribute('href', claim.href);
    expect(
      within(hero).getByRole('link', { name: DSP_LINKS_COPY.quietLink.label })
    ).toHaveAttribute('href', DSP_LINKS_COPY.quietLink.href);

    for (const link of DSP_LINKS_COPY.links) {
      expect(
        screen
          .getAllByRole('link', { name: link.label })
          .some(anchor => anchor.getAttribute('href') === link.href)
      ).toBe(true);
    }
  });

  it('shows the Apple suggestion and the paste form', () => {
    render(<DspLinksLanding />);

    expect(
      screen.getByRole('heading', { name: DSP_LINKS_COPY.suggestion.title })
    ).toBeVisible();
    expect(
      screen.getByRole('img', { name: DSP_LINKS_COPY.shots.suggestion.alt })
    ).toHaveAttribute('src', DSP_LINKS_COPY.shots.suggestion.src);

    expect(
      screen.getByRole('heading', { name: DSP_LINKS_COPY.paste.title })
    ).toBeVisible();
    expect(
      screen.getByRole('img', { name: DSP_LINKS_COPY.shots.paste.alt })
    ).toHaveAttribute('src', DSP_LINKS_COPY.shots.paste.src);
  });

  it('shows the listener release page and Apple in each store', () => {
    render(<DspLinksLanding />);

    expect(
      screen.getByRole('heading', { name: DSP_LINKS_COPY.listeners.title })
    ).toBeVisible();
    expect(
      screen.getByRole('img', { name: DSP_LINKS_COPY.shots.listeners.alt })
    ).toHaveAttribute('src', DSP_LINKS_COPY.shots.listeners.src);

    expect(
      screen.getByRole('heading', { name: DSP_LINKS_COPY.country.title })
    ).toBeVisible();
    expect(
      screen.getByRole('img', { name: DSP_LINKS_COPY.shots.country.alt })
    ).toHaveAttribute('src', DSP_LINKS_COPY.shots.country.src);

    expect(
      screen.getByRole('heading', { name: DSP_LINKS_COPY.closing.title })
    ).toBeVisible();
    expect(screen.queryByText(/pre-save/i)).toBeNull();
    expect(screen.queryByText(/email/i)).toBeNull();
  });
});

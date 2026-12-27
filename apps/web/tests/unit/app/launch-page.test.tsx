import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import LaunchPage from '@/app/(marketing)/launch/page';
import { getMarketingExportImage } from '@/lib/screenshots/registry';

function captureFile(scenarioId: string): string {
  return getMarketingExportImage(scenarioId).publicUrl.split('?')[0];
}

function srcOf(image: HTMLElement): string {
  return decodeURIComponent(image.getAttribute('src') ?? '');
}

describe('LaunchPage', () => {
  it('keeps the hero headline complete and balanced', () => {
    render(<LaunchPage />);

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Your entire music career. One intelligent link.',
    });

    expect(heading).toHaveClass('system-b-launch-hero-title', 'text-balance');
    expect(heading).toHaveClass('marketing-h1-max-two-lines');
    expect(
      screen.getByText(
        'Import Spotify, create smart links for every release, and give listeners a place to sign up.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('One clear next step')).toBeInTheDocument();
    const audienceHeading = screen.getByRole('heading', {
      level: 2,
      name: 'Your audience, counted.',
    });
    expect(audienceHeading).toBeInTheDocument();
    expect(
      audienceHeading.querySelector('span.inline-block')?.textContent
    ).toBe('audience, counted.');
    expect(
      screen.getByText(
        'The Audience screen shows how many people you have and how many joined in the last 30 days.'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText('Your own photo, name and links')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Third-party branding in the way')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/turn listeners into fans you own/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Owned fan conversion')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Know every fan by name.')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('7M')).not.toBeInTheDocument();
  });

  it('shows the profile as a catalog capture, not a drawn mockup', () => {
    render(<LaunchPage />);

    const image = within(screen.getByTestId('launch-profile-stage')).getByRole(
      'img'
    );

    expect(srcOf(image)).toContain(
      captureFile('demo-artist-profile-upcoming-mobile')
    );
    expect(image).toHaveAccessibleName(
      /Ivo Lindqvist's Jovie profile.*Paper Satellites/
    );
    expect(
      screen.queryByRole('figure', {
        name: 'Profile Preview Showing Adaptive CTA Behavior',
      })
    ).not.toBeInTheDocument();
  });

  it('shows smart links and the audience as captures of the real app', () => {
    render(<LaunchPage />);

    for (const [testId, scenarioId] of [
      [
        'launch-smart-links-capture',
        'dashboard-release-sidebar-platforms-desktop',
      ],
      ['launch-audience-capture', 'dashboard-audience-desktop'],
    ] as const) {
      const image = within(screen.getByTestId(testId)).getByRole('img');
      expect(srcOf(image)).toContain(captureFile(scenarioId));
    }

    // The hand-built browser chrome and audience table are gone.
    expect(screen.queryByText('app.jov.ie / Releases')).not.toBeInTheDocument();
    expect(screen.queryByText('app.jov.ie / Audience')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Audience Table' })
    ).not.toBeInTheDocument();
  });

  it('describes the assistant without a scripted chat', () => {
    render(<LaunchPage />);

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'AI that knows your music.',
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('> Write me a bio for a press kit')
    ).not.toBeInTheDocument();
  });
});

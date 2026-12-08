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
    expect(screen.queryByText('7M')).not.toBeInTheDocument();
  });

  it('shows the profile as a catalog capture, not a drawn mockup', () => {
    render(<LaunchPage />);

    const image = within(screen.getByTestId('launch-profile-stage')).getByRole(
      'img'
    );

    expect(srcOf(image)).toContain(captureFile('template-profile-live-mobile'));
    expect(image).toHaveAccessibleName(/Jovie profile/);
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

  it('leads with release planning and keeps the scripted chat out', () => {
    render(<LaunchPage />);

    const heading = screen.getByRole('heading', {
      level: 2,
      name: 'Plan your next release.',
    });
    const releasePlanning = screen.getByRole('region', {
      name: 'Plan your next release.',
    });
    expect(within(releasePlanning).getByText('Release planning')).toBeVisible();
    expect(releasePlanning).toContainElement(heading);
    expect(
      screen.queryByText('> Write me a bio for a press kit')
    ).not.toBeInTheDocument();
  });

  it('describes the artist outcome in the software and organization schemas', () => {
    const { container } = render(<LaunchPage />);
    const schemas = Array.from(
      container.querySelectorAll('script[type="application/ld+json"]'),
      node => JSON.parse(node.textContent ?? '{}')
    );

    for (const type of ['SoftwareApplication', 'Organization']) {
      expect(schemas.find(schema => schema['@type'] === type)).toMatchObject({
        description:
          'Give people one place to hear your latest release and sign up for your updates.',
      });
    }
  });
});

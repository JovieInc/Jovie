import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-personas';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DemoShowcaseSurface } from './DemoShowcaseSurface';
import { DEMO_SHOWCASE_SURFACE_IDS } from './showcase-surfaces';

vi.mock('@/components/providers/NuqsProvider', async () => ({
  NuqsProvider: (await import('nuqs/adapters/testing')).NuqsTestingAdapter,
}));

const query = vi.hoisted(() => ({ params: '' }));

vi.mock('next/navigation', () => ({
  usePathname: () => '/demo/showcase',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query.params),
}));

async function renderAudience() {
  render(<DemoShowcaseSurface surface='audience' />);
  await act(async () => {
    await import('@/features/dashboard/organisms/DashboardAudienceClient');
  });
}

describe('DemoShowcaseSurface', () => {
  beforeEach(() => {
    query.params = '';
  });

  it('leaves the smart-links proofs to the showcase page, not this surface', async () => {
    expect(DEMO_SHOWCASE_SURFACE_IDS).toContain('smart-links-proofs');
    const { default: DemoShowcasePage } = await import(
      '@/app/demo/showcase/[surface]/page'
    );
    render(
      await DemoShowcasePage({
        params: Promise.resolve({ surface: 'smart-links-proofs' }),
      })
    );
    expect(screen.getByTestId('smart-links-every-release')).toBeInTheDocument();
  });

  it('renders the earnings example without reading the signed-in dashboard', async () => {
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({}));
    try {
      render(<DemoShowcaseSurface surface='earnings' />);
      expect(
        await screen.findByTestId('dashboard-earnings-workspace')
      ).toBeVisible();
      expect(request.mock.calls.map(([url]) => String(url))).not.toContainEqual(
        expect.stringMatching(/\/api\/(?:dashboard|dsp)\//)
      );
    } finally {
      request.mockRestore();
    }
  });

  it('renders the current Audience screen with people and growth', async () => {
    await renderAudience();
    const audience = screen.getByTestId('demo-showcase-audience');
    expect(audience).toHaveTextContent('1,204');
    expect(audience).toHaveTextContent('86 first visited in the last 90 days.');
    expect(screen.getByTestId('audience-overview-growth')).toBeInTheDocument();
    expect(audience.querySelectorAll('[data-table-person-cell]')).toHaveLength(
      20
    );
  });

  it('renders the released catalog without scheduled or draft releases', () => {
    render(<DemoShowcaseSurface surface='released-catalog' />);
    expect(screen.getAllByText('Night Ferry').length).toBeGreaterThan(0);
    expect(screen.queryByText('Paper Satellites')).toBeNull();
  });

  it('shows the pay QR card alone for the picture on /pay', async () => {
    query.params = 'view=qr';
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({}));
    try {
      render(<DemoShowcaseSurface surface='earnings' />);
      expect(await screen.findByAltText('QR code for tip page')).toBeVisible();
      expect(
        screen.queryByTestId('dashboard-earnings-workspace')
      ).not.toBeInTheDocument();
    } finally {
      request.mockRestore();
    }
  });

  it('shows the Audience count and growth chart', async () => {
    await renderAudience();
    const totals = screen.getAllByText('1,204');
    expect(totals).toHaveLength(3);
    for (const total of totals) expect(total).toBeVisible();
    expect(screen.getByTestId('audience-overview-growth')).toBeInTheDocument();
  });

  it('renders the release tracked-links capture', async () => {
    const { container } = render(
      <DemoShowcaseSurface surface='release-tracked-links' />
    );
    expect(
      screen.getByTestId('demo-release-tracked-links-capture')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders the audience overview with its count and growth chart', async () => {
    await renderAudience();
    expect(screen.getByTestId('demo-showcase-audience')).toHaveTextContent(
      '1,204'
    );
    expect(screen.getByTestId('audience-overview-growth')).toBeInTheDocument();
  });

  it('renders the failed releases state from the query string', async () => {
    query.params = 'state=failed';
    const { container } = render(<DemoShowcaseSurface surface='releases' />);
    expect(
      screen.getByTestId('demo-showcase-releases-failed')
    ).toBeInTheDocument();
    // ReleasesEmptyState titles its card with an h3 under the page h1 (owned
    // by that component, outside this surface); every other rule still runs.
    await expectNoA11yViolations(container, {
      rules: { 'heading-order': { enabled: false } },
    });
  });

  it('reviews the demo artist under the reserved demo handle', () => {
    render(<DemoShowcaseSurface surface='onboarding-profile-review' />);
    expect(
      screen.getByText(`@${INTERNAL_DJ_DEMO_PERSONA.profile.handle}`)
    ).toBeVisible();
  });

  it('keeps the handle typed into the onboarding step', async () => {
    const user = userEvent.setup();
    render(<DemoShowcaseSurface surface='onboarding-handle' />);
    const input = screen.getByRole('textbox');
    await user.clear(input);
    await user.type(input, 'newhandle');
    expect(input).toHaveValue('newhandle');
    expect(input).toHaveFocus();
  });
});

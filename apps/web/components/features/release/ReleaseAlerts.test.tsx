import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferredDspRedirect } from '@/app/[username]/[slug]/PreferredDspRedirect';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import { WEB196_RELEASE_ARGS } from '@/app/r/[slug]/ReleaseLandingPage.stories';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { LISTEN_COOKIE } from '@/constants/app';
import { NOTIFICATION_CONTACTS_KEY } from '@/lib/notifications/alert-memory';
import { alertsOfferedKey } from '@/lib/notifications/alerts-first';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseAlerts } from './ReleaseAlerts';
import { RELEASE_ALERTS_ARTIST as ARTIST } from './ReleaseAlerts.stories';

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  subscribe: vi.fn(),
  track: vi.fn(),
}));
vi.mock('@/lib/queries/useNotificationStatusQuery', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/lib/queries/useNotificationStatusQuery')
  >()),
  useNotificationStatusQuery: mocks.status,
  useSubscribeNotificationsMutation: () => ({ mutateAsync: mocks.subscribe }),
}));
vi.mock('@/lib/analytics', () => ({ track: mocks.track }));
vi.mock('@/lib/tracking/json-beacon', () => ({ postJsonBeacon: vi.fn() }));

const REASON = 'Join the artist’s list for new music.';
const pill = () => screen.findByRole('button', { name: 'Get Alerts' });

function returnToPage() {
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

function rememberFan() {
  localStorage.setItem(
    NOTIFICATION_CONTACTS_KEY,
    JSON.stringify({ email: 'nora@example.com' })
  );
}

describe('ReleaseAlerts', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/ivo-lindqvist/half-light');
    mocks.status.mockReturnValue({ isLoading: true });
    mocks.subscribe.mockReset();
    mocks.track.mockReset();
  });
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.cookie = `${LISTEN_COOKIE}=; path=/; max-age=0`;
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('is on the page of a claimed artist, after Listen, and nowhere else', async () => {
    const page = (alertsArtist: typeof ARTIST | null) => (
      <DemoClientProviders>
        <ReleaseLandingPage
          {...WEB196_RELEASE_ARGS}
          alertsArtist={alertsArtist}
        />
      </DemoClientProviders>
    );
    const { rerender } = render(page(ARTIST));
    const button = await pill();
    const listen = screen.getByRole('link', { name: /^Listen on / });
    expect(
      listen.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(REASON)).not.toBeInTheDocument();

    // Tapping Listen, then coming back, says once why alerts are worth it.
    fireEvent.click(listen);
    returnToPage();
    expect(screen.getByText(REASON)).toBeVisible();

    rerender(page(null));
    expect(screen.queryByTestId('release-alerts')).not.toBeInTheDocument();
  });

  it('opens the shared sheet from the keyboard and counts the sign-up as a song page one', async () => {
    const user = userEvent.setup();
    mocks.subscribe.mockResolvedValue({
      success: true,
      pendingConfirmation: true,
      emailDispatched: true,
      requiresOtp: false,
    });
    const { container } = render(
      <ReleaseAlerts artist={ARTIST} releaseId='release-1' />
    );
    const button = await pill();
    await expectNoA11yViolations(container);
    button.focus();
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', {
      name: `Get ${ARTIST.name} alerts`,
    });
    expect(mocks.track).toHaveBeenCalledWith(
      'alert_cta_click',
      expect.objectContaining({
        source: 'release_page',
        release_id: 'release-1',
      })
    );
    await user.type(within(dialog).getByRole('textbox'), 'nora@example.com');
    await user.click(
      within(dialog).getByRole('button', { name: 'Get Alerts' })
    );
    expect(await screen.findByText('Check your email')).toBeVisible();
    expect(mocks.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'release_page',
        openKind: 'release',
        sourceContext: expect.objectContaining({ release_id: 'release-1' }),
      })
    );
    for (const [, properties] of mocks.track.mock.calls)
      expect(JSON.stringify(properties)).not.toContain('nora@example.com');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(button).toHaveFocus();
  });

  it('says so when the email could not be sent', async () => {
    const user = userEvent.setup();
    mocks.subscribe.mockResolvedValue({
      success: true,
      pendingConfirmation: true,
      emailDispatched: false,
      requiresOtp: false,
    });
    render(<ReleaseAlerts artist={ARTIST} />);
    await user.click(await pill());
    await user.type(
      await screen.findByRole('textbox'),
      'nora@example.com{Enter}'
    );
    expect(await screen.findByText('We couldn’t send the email')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Send Again' })).toBeEnabled();
  });

  it('keeps its space empty while a known fan is looked up, then links to manage', async () => {
    rememberFan();
    const { rerender } = render(<ReleaseAlerts artist={ARTIST} />);
    const slot = screen.getByTestId('release-alerts');
    await vi.waitFor(() => expect(mocks.status).toHaveBeenCalled());
    expect(slot).toHaveAttribute('data-state', 'checking');
    expect(slot).toHaveClass('min-h-16');
    expect(slot).toBeEmptyDOMElement();

    mocks.status.mockReturnValue({
      isLoading: false,
      data: {
        channels: { email: true },
        details: { email: 'nora@example.com' },
      },
    });
    rerender(<ReleaseAlerts artist={{ ...ARTIST }} />);
    expect(
      await screen.findByRole('link', { name: 'Alerts On' })
    ).toHaveAttribute('href', `/${ARTIST.handle}?mode=subscribe`);
    expect(
      screen.queryByRole('button', { name: 'Get Alerts' })
    ).not.toBeInTheDocument();
  });

  it('asks the server nothing while a remembered service is opening', async () => {
    rememberFan();
    mocks.status.mockClear();
    document.cookie = `${LISTEN_COOKIE}=spotify; path=/`;
    const replace = vi.fn();
    vi.stubGlobal('location', {
      pathname: '/ivo-lindqvist/half-light',
      search: '',
      hash: '',
      replace,
    });
    render(
      <>
        <PreferredDspRedirect
          artistHandle={ARTIST.handle}
          providerLinks={[
            {
              providerId: 'spotify',
              url: 'https://open.spotify.com/album/1',
            },
          ]}
        />
        <ReleaseAlerts artist={ARTIST} />
      </>
    );
    expect(replace).toHaveBeenCalledTimes(1);
    await act(async () => {});
    expect(mocks.status).not.toHaveBeenCalled();
    expect(screen.getByTestId('release-alerts')).toBeEmptyDOMElement();

    // The service opened in its own app and the fan is back on the page.
    localStorage.clear();
    returnToPage();
    expect(await pill()).toBeVisible();
    expect(screen.getByText(REASON)).toBeVisible();
  });

  it('notes the offer only once the button is really on the screen', async () => {
    let show = (_visible: boolean) => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
          show = isIntersecting => report([{ isIntersecting }]);
        }
        observe() {}
        disconnect() {}
      }
    );
    render(<ReleaseAlerts artist={ARTIST} releaseId='release-1' />);
    await pill();
    show(false);
    expect(localStorage.getItem(alertsOfferedKey(ARTIST.id))).toBeNull();
    show(true);
    expect(localStorage.getItem(alertsOfferedKey(ARTIST.id))).toBe('1');
  });
});

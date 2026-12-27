import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectorsClient } from './ConnectorsClient';
import { SettingsIntegrationsPage } from './SettingsIntegrationsPage';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('../../app-shell-route-context', () => ({
  loadAppShellRouteContext: async () => ({
    ok: true,
    userId: 'user',
    profileId: 'artist',
  }),
}));
const load = vi.hoisted(() => vi.fn());
vi.mock('./connectors-data', () => ({ loadSettingsConnectorsData: load }));

const missingSetup = {
  status: 'not_connected',
  available: false,
  reasonCode: 'deployment_setup',
} as const;

describe('YouTube in Connections', () => {
  it.each(['/app/settings/connectors', '/app/ov/integrations'])(
    'does not treat configured credentials as verified YouTube consent on %s',
    async route => {
      const configured = { status: 'not_connected', available: true };
      load.mockResolvedValueOnce({
        connectors: {
          gmail: configured,
          google_calendar: configured,
          spotify: configured,
          youtube: configured,
        },
      });
      render(await SettingsIntegrationsPage({ route }));
      expect(screen.queryByText(/YouTube/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /YouTube/ })).toBeNull();
      expect(screen.queryByTestId('connector-setup-notice')).toBeNull();
      for (const provider of ['Gmail', 'Google Calendar', 'Spotify']) {
        expect(
          screen.getByRole('button', { name: `Connect ${provider}` })
        ).toBeEnabled();
      }
    }
  );

  it('omits YouTube from both rows and notices until setup is available', () => {
    render(
      <ConnectorsClient
        connectors={{
          gmail: missingSetup,
          google_calendar: missingSetup,
          spotify: { status: 'not_connected', available: true },
          youtube: missingSetup,
        }}
        creatorProfileId='artist'
        isDev={false}
      />
    );
    expect(screen.getByTestId('connector-setup-notice')).toHaveTextContent(
      'Gmail, Google Calendar'
    );
    expect(screen.queryByText(/YouTube/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('status', { name: /YouTube/ })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Connect Spotify' })
    ).toBeEnabled();
  });

  it('shows one identity-scoped row once the connector is available', () => {
    const ready = { status: 'not_connected', available: true } as const;
    render(
      <ConnectorsClient
        connectors={{
          gmail: ready,
          google_calendar: ready,
          spotify: ready,
          youtube: ready,
        }}
        creatorProfileId='artist'
        isDev={false}
      />
    );
    expect(screen.getAllByRole('status', { name: /YouTube/ })).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Connect YouTube' })
    ).toBeEnabled();
    expect(screen.queryByTestId('connector-setup-notice')).toBeNull();
  });
});

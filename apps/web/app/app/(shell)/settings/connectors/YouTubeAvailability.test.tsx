import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectorsClient } from './ConnectorsClient';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const missingSetup = {
  status: 'not_connected',
  available: false,
  reasonCode: 'deployment_setup',
} as const;

describe('YouTube in Connections', () => {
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

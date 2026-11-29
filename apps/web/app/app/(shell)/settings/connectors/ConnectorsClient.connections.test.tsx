import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/feedback', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('@/components/features/dashboard/organisms/SettingsSection', () => ({
  SettingsSection: ({
    children,
    title,
  }: {
    readonly children: ReactNode;
    readonly title?: string;
  }) => (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  ),
}));
vi.mock('@/components/molecules/settings/SettingsPanel', () => ({
  SettingsPanel: ({
    children,
    title,
  }: {
    readonly children: ReactNode;
    readonly title?: string;
  }) => (
    <section>
      {title ? <h2>{title}</h2> : null}
      {children}
    </section>
  ),
}));

import { ConnectorsClient } from './ConnectorsClient';

// Signed-in /app audit (2026-11-28), IA-07 and CON-01.
describe('Connections settings', () => {
  it('uses the nav name, Connections, as its only screen name (IA-07)', () => {
    render(
      <ConnectorsClient
        connectors={{
          gmail: { status: 'not_connected' },
          google_calendar: { status: 'not_connected' },
          spotify: { status: 'not_connected' },
          youtube: { status: 'not_connected' },
        }}
        creatorProfileId='22222222-2222-4222-8222-222222222222'
        isDev={false}
      />
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Connections' })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Integrations|Connected accounts/)).toBeNull();
  });

  it('offers no Connect for a connector whose server setup is missing (CON-01)', () => {
    render(
      <ConnectorsClient
        connectors={{
          gmail: { status: 'not_connected' },
          google_calendar: { status: 'not_connected' },
          spotify: {
            status: 'not_connected',
            available: false,
            unavailableReason: "Jovie doesn't offer this connection.",
          },
          youtube: { status: 'not_connected' },
        }}
        creatorProfileId='22222222-2222-4222-8222-222222222222'
        isDev={false}
      />
    );
    expect(
      screen.getByRole('status', { name: 'Spotify status: Not Offered' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Connect Spotify/ })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Connect YouTube' })
    ).toBeEnabled();
  });
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConnectorCard } from './ConnectorCard';

// Signed-in /app audit (2026-11-28), CON-01. A connector whose server setup is
// missing is shown as not offered, with no Connect control, never as a
// disabled button explaining why it cannot work (JOV-INV-046).
const DEAD_END = /unavailable|not available|cannot be connected|coming soon/i;

describe('ConnectorCard for a connector Jovie cannot start', () => {
  it('shows it as not offered with no Connect control', () => {
    render(
      <ConnectorCard
        provider='spotify'
        status='not_connected'
        offered={false}
        unavailableReason="Jovie doesn't offer this connection."
        onConnect={vi.fn()}
      />
    );
    expect(
      screen.getByRole('status', { name: 'Spotify status: Not Offered' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Connect Spotify/ })
    ).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('connector-detail-spotify')).toHaveTextContent(
      "Jovie doesn't offer this connection."
    );
    expect(document.body.textContent ?? '').not.toMatch(DEAD_END);
  });

  it('keeps Disconnect for an existing connection and offers no Reconnect', () => {
    render(
      <ConnectorCard
        provider='gmail'
        status='connected'
        offered={false}
        accountLabel='artist@example.com'
        scopes={[]}
        onConnect={vi.fn()}
        onDisconnect={vi.fn()}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Disconnect Gmail' })
    ).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Reconnect/ })).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(DEAD_END);
  });

  it('shows no disabled Reconnect when the connection state cannot be read', () => {
    render(
      <ConnectorCard
        provider='gmail'
        status='unavailable'
        onConnect={vi.fn()}
      />
    );
    expect(
      screen.getByRole('status', { name: 'Gmail status: Not Checked' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('connector-detail-gmail')).toHaveTextContent(
      "Couldn't check this connection. Try again later."
    );
  });

  it('reads an unread connection state as not checked, not as not offered', () => {
    render(
      <ConnectorCard
        provider='gmail'
        status='unavailable'
        offered={false}
        unavailableReason='Connections could not be read. Refresh to try again.'
        onConnect={vi.fn()}
      />
    );
    expect(
      screen.getByRole('status', { name: 'Gmail status: Not Checked' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

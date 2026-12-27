import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fanConfirmationKey } from '@/lib/notifications/alert-memory';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { RELEASE_ALERTS_ARTIST as ARTIST } from './ReleaseAlerts.stories';
import { ReleaseAlertsPanel } from './ReleaseAlertsPanel';

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

function panel(openRequest: number, onStatusChange = vi.fn()) {
  return (
    <ReleaseAlertsPanel
      artist={ARTIST}
      openRequest={openRequest}
      onStatusChange={onStatusChange}
      onClosed={vi.fn()}
    />
  );
}

it('stays closed until the fan asks, then opens one accessible sheet', async () => {
  const onStatusChange = vi.fn();
  const { rerender } = render(panel(0, onStatusChange));
  expect(onStatusChange).toHaveBeenLastCalledWith('off');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  rerender(panel(1, onStatusChange));
  const dialog = await screen.findByRole('dialog', {
    name: `Get ${ARTIST.name} alerts`,
  });
  await expectNoA11yViolations(dialog);
});

it('turns on once the link sent from this browser was used', async () => {
  sessionStorage.setItem(fanConfirmationKey(ARTIST.id), 'receipt');
  const post = vi.fn(async () => Response.json({ state: 'confirmed' }));
  vi.stubGlobal('fetch', post);
  const onStatusChange = vi.fn();
  render(panel(0, onStatusChange));
  await waitFor(() => expect(onStatusChange).toHaveBeenLastCalledWith('on'));
  expect(post).toHaveBeenCalledWith(
    '/api/notifications/confirm',
    expect.objectContaining({
      body: JSON.stringify({
        artist: ARTIST.id,
        token: 'receipt',
        action: 'status',
      }),
    })
  );
});

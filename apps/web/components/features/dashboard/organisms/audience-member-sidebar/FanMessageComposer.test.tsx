import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DEMO_AUDIENCE_MEMBERS } from '@/components/features/demo/mock-release-data';
import { copyToClipboard } from '@/hooks/useClipboard';
import { track } from '@/lib/analytics';
import { FanMessageComposer } from './FanMessageComposer';

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/hooks/useClipboard', () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

it('copies the edit, hands it to WhatsApp and records only the open action', async () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  const member = {
    ...DEMO_AUDIENCE_MEMBERS[0],
    displayName: 'Avery Stone',
    email: null,
    phone: '+12025550123',
    phoneVisibleToArtist: true,
  };
  const dialog = <FanMessageComposer member={member} onClose={vi.fn()} />;
  const view = render(dialog);
  fireEvent.change(await screen.findByRole('textbox'), {
    target: { value: 'An edit & more' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Copy Message' }));
  expect(copyToClipboard).toHaveBeenCalledWith('An edit & more');
  fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
  expect(open).toHaveBeenCalledWith(
    'https://wa.me/12025550123?text=An%20edit%20%26%20more',
    '_blank',
    'noopener,noreferrer'
  );
  expect(track).toHaveBeenCalledExactlyOnceWith('audience_message_opened', {
    app: 'WhatsApp',
    action: 'opened a message in WhatsApp',
  });
  open.mockRestore();
  view.unmount();
  render(dialog);
  expect(await screen.findByRole('textbox')).not.toHaveValue('An edit & more');
});

import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkRow } from '@/app/app/(shell)/links/links-model';
import {
  linksBaseRow,
  renderLinksWorkspace,
} from './LinksPageClient.test-utils';

const { copyToClipboardMock, toastSuccessMock, toastErrorMock } = vi.hoisted(
  () => ({
    copyToClipboardMock: vi.fn(),
    toastSuccessMock: vi.fn(),
    toastErrorMock: vi.fn(),
  })
);

vi.mock('@/hooks/useClipboard', () => ({
  copyToClipboard: copyToClipboardMock,
}));

vi.mock('@/components/feedback', () => ({
  toast: {
    success: toastSuccessMock,
    error: toastErrorMock,
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

import { LinksPageClient } from '@/app/app/(shell)/links/LinksPageClient';

describe('LinksPageClient tracked copy', () => {
  beforeEach(() => {
    copyToClipboardMock.mockReset();
    copyToClipboardMock.mockResolvedValue(true);
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
  });

  it.each(['Story', 'Bio', 'Reel'])(
    'copies the chosen %s preset only after selection',
    async placement => {
      const user = userEvent.setup();
      renderLinksWorkspace(<LinksPageClient rows={[linksBaseRow]} />);
      await user.click(
        screen.getByRole('button', {
          name: linksBaseRow.jovieUrl.replace('https://', ''),
        })
      );
      await user.click(screen.getByRole('tab', { name: 'Where To Share' }));
      await user.click(screen.getByRole('button', { name: 'Copy Link For' }));
      expect(copyToClipboardMock).not.toHaveBeenCalled();
      await user.click(
        await screen.findByRole('menuitem', { name: placement })
      );
      expect(copyToClipboardMock).toHaveBeenCalledWith(
        expect.stringContaining('utm_content=' + placement.toLowerCase())
      );
      expect(toastErrorMock).not.toHaveBeenCalled();
    }
  );
  it('copies source URLs without adding a second attribution', async () => {
    const user = userEvent.setup();
    const row: LinkRow = {
      ...linksBaseRow,
      id: 'source-poster',
      jovieUrl: 'https://jov.ie/s/poster',
    };
    renderLinksWorkspace(<LinksPageClient rows={[row]} />);
    await user.click(screen.getByRole('button', { name: 'jov.ie/s/poster' }));
    await user.click(screen.getByRole('tab', { name: 'Where To Share' }));
    expect(screen.queryByRole('button', { name: 'Copy Link For' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Copy Link' }));
    expect(copyToClipboardMock).toHaveBeenCalledWith(row.jovieUrl);
  });
});

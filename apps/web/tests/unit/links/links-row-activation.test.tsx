import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  LINKS_COLUMNS,
  OpenLinkInspectorContext,
} from '@/app/app/(shell)/links/links-columns';
import { UnifiedTable } from '@/components/organisms/table';
import {
  linksBaseRow,
  renderLinksWorkspace,
} from './LinksPageClient.test-utils';

vi.mock('@/hooks/useClipboard', () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/components/feedback', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

import { LinksPageClient } from '@/app/app/(shell)/links/LinksPageClient';

const baseRow = linksBaseRow;

describe('Links row activation', () => {
  it.each(['{Enter}', ' '])(
    'opens Links details from the focused Jovie Link button on %j',
    async key => {
      const user = userEvent.setup();
      renderLinksWorkspace(<LinksPageClient rows={[baseRow]} />);
      const button = screen.getByRole('button', {
        name: 'jov.ie/tim/midnight-city',
      });
      button.focus();
      await user.keyboard(key);

      expect(screen.getAllByTestId('links-inspector')).toHaveLength(1);
      expect(screen.getByTestId('links-inspector')).toHaveTextContent(
        'Midnight City'
      );
    }
  );

  it('activates the Jovie Link callback once per input without activating the row', async () => {
    const user = userEvent.setup();
    const openLink = vi.fn();
    const openRow = vi.fn();
    render(
      <OpenLinkInspectorContext value={openLink}>
        <UnifiedTable
          data={[baseRow]}
          columns={LINKS_COLUMNS}
          onRowClick={openRow}
          enableVirtualization={false}
        />
      </OpenLinkInspectorContext>
    );
    const button = screen.getByRole('button', {
      name: 'jov.ie/tim/midnight-city',
    });
    await user.click(button);
    expect(openLink).toHaveBeenCalledExactlyOnceWith(baseRow.id);
    openLink.mockClear();
    await user.keyboard('{Enter}');
    expect(openLink).toHaveBeenCalledExactlyOnceWith(baseRow.id);
    openLink.mockClear();
    await user.keyboard(' ');
    expect(openLink).toHaveBeenCalledExactlyOnceWith(baseRow.id);
    expect(openRow).not.toHaveBeenCalled();
  });
});

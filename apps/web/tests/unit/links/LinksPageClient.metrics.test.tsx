import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { LinksPageClient } from '@/app/app/(shell)/links/LinksPageClient';
import {
  linksBaseRow,
  renderLinksWorkspace,
} from './LinksPageClient.test-utils';

describe('LinksPageClient inspector metrics', () => {
  it.each([
    { clicks: 17, clicksLabel: '7d clicks', label: 'Clicks', period: true },
    { clicks: 3, clicksLabel: 'clicks', label: 'Clicks', period: false },
    { clicks: 0, clicksLabel: 'scans', label: 'Scans', period: false },
    { clicks: null, clicksLabel: '7d clicks', label: 'Clicks', period: false },
  ])(
    'shows $clicks $clicksLabel without inventing analytics',
    async ({ clicks, clicksLabel, label, period }) => {
      const user = userEvent.setup();
      renderLinksWorkspace(
        <LinksPageClient rows={[{ ...linksBaseRow, clicks, clicksLabel }]} />
      );
      await user.click(
        screen.getByRole('button', { name: 'jov.ie/tim/midnight-city' })
      );

      const stats = screen.getByTestId('entity-rail-stat-row');
      const values = within(stats).getAllByTestId('stat-tile-value');
      expect(values).toHaveLength(3);
      expect(stats).toHaveTextContent(label);
      expect(values[0]).toHaveTextContent(
        clicks === null ? 'Not measured' : String(clicks)
      );
      expect(values[0]).toHaveAttribute(
        'data-state',
        clicks === null ? 'not-measured' : 'value'
      );
      for (const value of values.slice(1)) {
        expect(value).toHaveAttribute('data-state', 'not-measured');
      }
      expect(Boolean(within(stats).queryByText('Last 7 days'))).toBe(period);
    }
  );

  it('uses only the actual last scan for source links', async () => {
    const user = userEvent.setup();
    renderLinksWorkspace(
      <LinksPageClient
        rows={[
          {
            ...linksBaseRow,
            clicks: 9,
            clicksLabel: 'scans',
            lastScannedAt: '2026-09-05T07:00:00.000Z',
          },
        ]}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'jov.ie/tim/midnight-city' })
    );

    const stats = screen.getByTestId('entity-rail-stat-row');
    expect(stats).toHaveTextContent('Last scan');
    expect(within(stats).getByText('Sep 5, 2026')).toHaveAttribute(
      'data-state',
      'value'
    );
    expect(within(stats).queryByText('Last click')).not.toBeInTheDocument();
  });
});

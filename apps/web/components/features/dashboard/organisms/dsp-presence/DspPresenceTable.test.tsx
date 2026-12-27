import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DspPresenceItem } from '@/app/app/(shell)/dashboard/presence/actions';
import { DspPresenceTable } from './DspPresenceTable';
import { buildMatchActions } from './match-actions';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => <img alt='' {...props} />,
}));

function item(overrides: Partial<DspPresenceItem>): DspPresenceItem {
  return {
    matchId: 'm-spotify',
    providerId: 'spotify',
    externalArtistName: 'Vellum Kite',
    externalArtistImageUrl: null,
    externalArtistUrl: 'https://music.example.test/kite',
    confidenceScore: null,
    confidenceBreakdown: null,
    matchingIsrcCount: 0,
    status: 'confirmed',
    matchSource: null,
    confirmedAt: null,
    ...overrides,
  };
}

describe('DspPresenceTable', () => {
  const items = [
    item({}),
    item({ matchId: 'm-apple', providerId: 'apple_music' }),
  ];

  it('uses the canonical table row height', () => {
    render(
      <DspPresenceTable
        items={items}
        selectedMatchId={null}
        onRowSelect={vi.fn()}
      />
    );

    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('data-table-row-mode', 'compact');
    expect(table.style.getPropertyValue('--table-row-height')).toBe('40px');
  });

  it('marks the selected row through the shared selected state', () => {
    render(
      <DspPresenceTable
        items={items}
        selectedMatchId='m-apple'
        onRowSelect={vi.fn()}
      />
    );

    const selected = screen.getByTestId('presence-match-row-apple_music');
    const other = screen.getByTestId('presence-match-row-spotify');
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(selected.className).toContain('system-b-table-row-selected');
    expect(other.className).not.toContain('system-b-table-row-selected');
    for (const row of [selected, other]) {
      expect(row.className).toContain('system-b-table-row-hover');
      expect(row.className).not.toMatch(/rounded-lg|color-mix/);
    }
  });
});

it('uses the same match actions for the row menu and right-click', async () => {
  const user = userEvent.setup();
  const match = item({ status: 'suggested', externalArtistUrl: null });
  const getActions = (row: DspPresenceItem) =>
    buildMatchActions(row, {
      enabled: true,
      busy: false,
      confirm: vi.fn(),
      reject: vi.fn(),
      remove: vi.fn(),
    });
  render(
    <DspPresenceTable
      items={[match]}
      selectedMatchId={null}
      onRowSelect={vi.fn()}
      getActions={getActions}
    />
  );
  await user.click(screen.getByRole('button', { name: 'More actions' }));
  async function labels() {
    return (await screen.findAllByRole('menuitem')).map(el => el.textContent);
  }
  expect(await labels()).toEqual(['Confirm', 'Reject']);
  await user.keyboard('{Escape}');
  await user.pointer({
    keys: '[MouseRight]',
    target: screen.getByTestId('presence-match-row-spotify'),
  });
  expect(await labels()).toEqual(['Confirm', 'Reject']);
});

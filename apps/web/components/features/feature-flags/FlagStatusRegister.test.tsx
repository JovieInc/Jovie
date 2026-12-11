import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CODE_FLAG_CONDITIONS } from '@/lib/flags/code-flag-conditions';
import { CODE_FLAGS, type CodeFlagName } from '@/lib/flags/code-flags';
import {
  describeCodeFlagStatuses,
  NO_CONDITION_RECORDED,
  STATUS_UNKNOWN,
} from '@/lib/flags/flag-status';
import { FlagStatusRegister } from './FlagStatusRegister';

const flagNames = Object.keys(CODE_FLAGS) as CodeFlagName[];

const defaultRows = describeCodeFlagStatuses(name => CODE_FLAGS[name]);

function isLiveByDefault(name: CodeFlagName): boolean {
  const { liveWhen } = CODE_FLAG_CONDITIONS[name];
  return liveWhen === 'off' ? !CODE_FLAGS[name] : CODE_FLAGS[name];
}

const offFlags = flagNames.filter(name => !isLiveByDefault(name));
const onFlags = flagNames.filter(name => isLiveByDefault(name));

describe('FlagStatusRegister', () => {
  it('renders every off code flag as a waiting bullet', () => {
    expect(offFlags.length).toBeGreaterThan(0);
    render(<FlagStatusRegister rows={defaultRows} />);

    for (const flag of offFlags) {
      const item = screen.getByTestId(`flag-status-${flag}`);
      expect(item).toHaveAttribute('data-flag-status', 'waiting');
      expect(item).toHaveTextContent(CODE_FLAG_CONDITIONS[flag].capability);
    }
  });

  it('renders every live code flag in the live group', () => {
    render(<FlagStatusRegister rows={defaultRows} />);
    const liveGroup = screen.getByTestId('flag-status-group-live');

    for (const flag of onFlags) {
      const item = within(liveGroup).getByTestId(`flag-status-${flag}`);
      expect(item).toHaveAttribute('data-flag-status', 'live');
      expect(item).toHaveTextContent(CODE_FLAG_CONDITIONS[flag].live);
    }
  });

  it('keeps the kill switch whose resting state is live out of the waiting list', () => {
    render(<FlagStatusRegister rows={defaultRows} />);
    expect(screen.queryByTestId('flag-status-group-waiting')).not.toBeNull();
    expect(
      within(screen.getByTestId('flag-status-group-live')).getByTestId(
        'flag-status-PUBLIC_SIGNUP_CLOSED'
      )
    ).toBeInTheDocument();
  });

  it('states that no condition is recorded instead of rendering an empty row', () => {
    render(<FlagStatusRegister rows={defaultRows} />);
    const item = screen.getByTestId(
      'flag-status-MUSIC_RESOLVER_PROVIDER_LINKS'
    );
    expect(item).toHaveTextContent(NO_CONDITION_RECORDED);
    expect(CODE_FLAG_CONDITIONS.MUSIC_RESOLVER_PROVIDER_LINKS.waitingOn).toBe(
      null
    );
  });

  it('gives every bullet exactly one non-empty condition line', () => {
    render(<FlagStatusRegister rows={defaultRows} />);

    for (const flag of flagNames) {
      const item = screen.getByTestId(`flag-status-${flag}`);
      const detail = item.lastElementChild;
      expect(detail).not.toBeNull();
      expect(detail?.textContent?.trim().length).toBeGreaterThan(0);
      expect(detail?.textContent?.trim()).not.toBe('');
    }
  });

  it('keeps the condition line inside its own bullet for screen readers', () => {
    render(<FlagStatusRegister rows={defaultRows} />);
    const waitingGroup = screen.getByTestId('flag-status-group-waiting');
    const list = within(waitingGroup).getByRole('list');
    const items = within(list).getAllByRole('listitem');

    expect(items).toHaveLength(
      offFlags.filter(flag => !isLiveByDefault(flag)).length
    );
    for (const flag of offFlags) {
      const item = within(list).getByTestId(`flag-status-${flag}`);
      expect(item.tagName).toBe('LI');
      expect(
        within(item).getByText(CODE_FLAG_CONDITIONS[flag].capability)
      ).toBe(item.firstElementChild);
    }
  });

  it('reports unknown status rather than guessing when a flag cannot be read', () => {
    const rows = describeCodeFlagStatuses(() => {
      throw new Error('flag read failed');
    });
    render(<FlagStatusRegister rows={rows} />);

    const unknownGroup = screen.getByTestId('flag-status-group-unknown');
    expect(within(unknownGroup).getAllByRole('listitem')).toHaveLength(
      flagNames.length
    );
    expect(screen.queryByTestId('flag-status-group-live')).toBeNull();
    expect(
      screen.getByTestId('flag-status-MUSICFETCH_FALLBACK')
    ).toHaveTextContent(STATUS_UNKNOWN);
  });

  it('renders nothing when there are no code flags', () => {
    const { container } = render(<FlagStatusRegister rows={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

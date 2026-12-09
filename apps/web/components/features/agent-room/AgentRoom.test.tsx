import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AgentRoom } from './AgentRoom';
import {
  FLEET_ROOM_FIXTURE_EVENTS,
  fleetRoomFixtureView,
  PROOF_EVENT,
} from './fixtures';

describe('AgentRoom', () => {
  it('opens activity with the keyboard, drafts a reply, and restores row focus on close', async () => {
    const user = userEvent.setup();
    const [, message] = FLEET_ROOM_FIXTURE_EVENTS;
    const body = 'A full message with details beyond the preview.';
    const action = vi.fn(async () => ({ status: 'idle' as const }));
    render(
      <AgentRoom
        view={fleetRoomFixtureView([
          FLEET_ROOM_FIXTURE_EVENTS[0],
          { ...message, body },
        ])}
        composer={{
          agents: [{ id: 'elsa', name: 'Elsa', threadRef: 'JOV-12296' }],
          action,
        }}
      />
    );

    expect(
      screen.queryByRole('region', { name: 'Room Detail' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    const first = screen.getByTestId('room-row-linear-comment:f79d0e91');
    const row = screen.getByTestId('room-row-linear-comment:272f1c92');
    await user.click(screen.getByRole('button', { name: 'Activity' }));
    first.focus();
    await user.keyboard('{ArrowDown}');
    expect(row).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(row).toHaveAttribute('aria-selected', 'true');

    const detail = screen.getByRole('region', { name: 'Room Detail' });
    expect(within(detail).getByRole('heading')).toHaveFocus();
    expect(within(detail).getByText(body)).toBeInTheDocument();
    expect(
      within(detail).getByRole('link', { name: 'JOV-12296' })
    ).toHaveAttribute(
      'href',
      'https://linear.app/jovie/issue/JOV-12296#comment-272f1c92'
    );

    await user.click(within(detail).getByRole('button', { name: 'Reply' }));
    expect(within(detail).getByRole('combobox', { name: 'To' })).toHaveValue(
      'elsa'
    );
    await user.type(
      within(detail).getByRole('textbox', { name: 'Message' }),
      'Draft only'
    );
    expect(within(detail).getByRole('textbox')).toHaveValue('Draft only');
    expect(action).not.toHaveBeenCalled();

    await user.click(
      within(detail).getByRole('button', { name: /Back|Close Detail/ })
    );
    expect(
      screen.queryByRole('region', { name: 'Room Detail' })
    ).not.toBeInTheDocument();
    expect(row).toHaveFocus();
  });

  it('filters by sender or recipient and exposes the roster as its own grid', async () => {
    const user = userEvent.setup();
    const view = fleetRoomFixtureView();
    render(<AgentRoom view={view} />);

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Filter By Agent' }),
      'elsa'
    );
    expect(screen.getAllByTestId(/^room-row-/)).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Roster' }));
    expect(screen.getAllByTestId(/^room-row-/)).toHaveLength(
      view.agents.length
    );
    const codex = screen.getByTestId('room-row-codex');
    expect(within(codex).getByText('Blocked')).toBeInTheDocument();
    await user.click(codex);
    expect(
      within(screen.getByRole('region', { name: 'Room Detail' })).getByText(
        /couldn't start a task/
      )
    ).toBeInTheDocument();
  });

  it('opens and closes a new message from its toolbar button', async () => {
    const user = userEvent.setup();
    render(
      <AgentRoom
        view={fleetRoomFixtureView([])}
        composer={{
          agents: [{ id: 'elsa', name: 'Elsa', threadRef: 'JOV-12296' }],
          action: async () => ({ status: 'idle' }),
        }}
      />
    );
    const open = screen.getByRole('button', { name: 'New Message' });
    await user.click(open);
    expect(screen.getByRole('combobox', { name: 'To' })).toHaveValue('');
    await user.click(screen.getByRole('button', { name: /Back|Close Detail/ }));
    expect(open).toHaveFocus();
  });

  it('renders an embeddable image inline in the detail and opens it fullscreen (JOV-16947)', async () => {
    const user = userEvent.setup();
    render(
      <AgentRoom
        view={fleetRoomFixtureView([FLEET_ROOM_FIXTURE_EVENTS[0], PROOF_EVENT])}
      />
    );

    await user.click(screen.getByTestId(`room-row-${PROOF_EVENT.id}`));
    const detail = screen.getByRole('region', { name: 'Room Detail' });

    // The list excerpt strips the image; the detail body keeps it inline.
    expect(screen.getByTestId(`room-row-${PROOF_EVENT.id}`)).toHaveTextContent(
      PROOF_EVENT.excerpt
    );
    const zoom = within(detail).getByRole('button', {
      name: 'Open image: Signed route receipt proof sheet',
    });
    const image = within(zoom).getByRole('img');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image.className).toContain('object-contain');
    expect(image.className).toContain('max-h-64');

    // Keyboard opens the fullscreen dialog; Escape closes it again.
    await user.click(zoom);
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('img', {
        name: 'Signed route receipt proof sheet',
      })
    ).toHaveAttribute('src', PROOF_EVENT.body?.match(/\((.+)\)/u)?.[1]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Enter on the focused zoom control opens the same dialog.
    zoom.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('never renders an image whose source fails the protocol guardrail', async () => {
    const user = userEvent.setup();
    const hostile: typeof PROOF_EVENT = {
      ...PROOF_EVENT,
      id: 'linear-comment:hostile-1',
      excerpt: 'A hostile comment with an unsafe image source.',
      body: 'Proof: ![x](javascript:alert(1))',
    };
    render(
      <AgentRoom
        view={fleetRoomFixtureView([FLEET_ROOM_FIXTURE_EVENTS[0], hostile])}
      />
    );

    await user.click(screen.getByTestId(`room-row-${hostile.id}`));
    const detail = screen.getByRole('region', { name: 'Room Detail' });
    expect(detail).toHaveTextContent('Proof:');
    expect(within(detail).queryByRole('img')).not.toBeInTheDocument();
    expect(
      within(detail).queryByRole('button', { name: /Open image/ })
    ).not.toBeInTheDocument();
  });
});

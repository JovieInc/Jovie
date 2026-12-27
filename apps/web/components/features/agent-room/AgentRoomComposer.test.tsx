import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { setupMenuInteractions } from '@/tests/utils/menu-interactions';
import {
  AgentRoomComposer,
  type AgentRoomComposerState,
} from './AgentRoomComposer';

const AGENTS = [
  { id: 'summer', name: 'Summer' },
  { id: 'chloe', name: 'Chloe' },
];

setupMenuInteractions();
describe('AgentRoomComposer', () => {
  it('sends the chosen agent and text, then shows the result', async () => {
    const user = userEvent.setup();
    const action = vi.fn(
      async (
        _previous: AgentRoomComposerState,
        formData: FormData
      ): Promise<AgentRoomComposerState> => ({
        status: 'sent',
        message: `Posted to ${String(formData.get('agentId'))}: ${String(formData.get('text'))}`,
      })
    );
    render(<AgentRoomComposer agents={AGENTS} action={action} maxChars={50} />);
    await user.click(screen.getByRole('combobox', { name: /^To/ }));
    await user.click(screen.getByRole('option', { name: 'Chloe' }));
    const message = screen.getByLabelText('Message');
    expect(message).toHaveAttribute('maxLength', '50');
    fireEvent.change(message, { target: { value: 'status?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Posted to chloe: status?'
      )
    );
    expect(action).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Message')).toHaveValue('');
  });

  it('keeps text typed while a send is in flight', async () => {
    const user = userEvent.setup();
    let finish: (state: AgentRoomComposerState) => void = () => undefined;
    const action = vi.fn(
      () =>
        new Promise<AgentRoomComposerState>(resolve => {
          finish = resolve;
        })
    );
    render(<AgentRoomComposer agents={AGENTS} action={action} />);
    await user.click(screen.getByRole('combobox', { name: /^To/ }));
    await user.click(screen.getByRole('option', { name: 'Chloe' }));
    const message = screen.getByLabelText('Message');
    fireEvent.change(message, { target: { value: 'first' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    fireEvent.change(message, { target: { value: 'second' } });
    finish({ status: 'sent', message: 'Posted in JOV-7998.' });
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Posted in JOV-7998.'
      )
    );
    expect(message).toHaveValue('second');
  });

  it('keeps the unsent message and agent when the send fails', async () => {
    const user = userEvent.setup();
    const action = vi.fn(
      async (): Promise<AgentRoomComposerState> => ({
        status: 'error',
        message: 'Linear did not take the message. Try again.',
      })
    );
    render(<AgentRoomComposer agents={AGENTS} action={action} />);
    const agent = screen.getByRole('combobox', { name: /^To/ });
    await user.click(agent);
    await user.click(screen.getByRole('option', { name: 'Chloe' }));
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'status?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Linear did not take the message.'
      )
    );
    expect(screen.getByLabelText('Message')).toHaveValue('status?');
    expect(agent).toHaveTextContent('Chloe');
  });

  it('lists only the agents it is given', async () => {
    const user = userEvent.setup();
    render(
      <AgentRoomComposer
        agents={AGENTS}
        action={async () => ({ status: 'idle' })}
      />
    );
    await user.click(screen.getByRole('combobox', { name: /^To/ }));
    expect(
      screen.getAllByRole('option').map(option => option.textContent)
    ).toEqual(['Summer', 'Chloe']);
  });
});

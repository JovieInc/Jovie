import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { OpportunityInboxCardViewModel } from '@/lib/connectors/opportunity-inbox-types';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { ChatPinnedOpportunityHeader } from './ChatPinnedOpportunityHeader';

const card: OpportunityInboxCardViewModel = {
  id: 'pin-1',
  signalType: 'other',
  typeLabel: 'Suggestion',
  createdAt: '2026-07-01T12:00:00.000Z',
  title: 'Detroit listeners up 340%',
  why: 'Promoter at Magic Stick reached out.',
  primaryActionLabel: 'Review pitch',
  status: 'pending',
  category: 'suggestion',
};

describe('ChatPinnedOpportunityHeader', () => {
  it('renders the pinned card summary', () => {
    render(<ChatPinnedOpportunityHeader card={card} onUnpin={vi.fn()} />);

    expect(screen.getByTestId('chat-pinned-opportunity-header')).toBeTruthy();
    expect(screen.getByText('Detroit listeners up 340%')).toBeTruthy();
    expect(
      screen.getByText('Promoter at Magic Stick reached out.')
    ).toBeTruthy();
  });

  it('calls onUnpin from the dismiss control', () => {
    const onUnpin = vi.fn();
    render(<ChatPinnedOpportunityHeader card={card} onUnpin={onUnpin} />);

    fireEvent.click(screen.getByTestId('chat-pinned-opportunity-unpin'));
    expect(onUnpin).toHaveBeenCalledTimes(1);
  });
});

describe('ChatPinnedOpportunityHeader unpin control', () => {
  it('renders a type=button unpin control that fires onUnpin on userEvent.click', async () => {
    const user = userEvent.setup();
    const onUnpin = vi.fn();
    render(<ChatPinnedOpportunityHeader card={card} onUnpin={onUnpin} />);
    const unpin = screen.getByRole('button', { name: 'Unpin Opportunity' });
    expect(unpin).toHaveAttribute(
      'data-testid',
      'chat-pinned-opportunity-unpin'
    );
    expect(unpin).toHaveClass('h-7', 'w-7');
    expect(unpin).toHaveAttribute('type', 'button');
    await user.click(unpin);
    expect(onUnpin).toHaveBeenCalledOnce();
  });
});

describe('ChatPinnedOpportunityHeader muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<ChatPinnedOpportunityHeader card={card} onUnpin={vi.fn()} />);
    expectTertiaryNotQuaternary();
  });
});

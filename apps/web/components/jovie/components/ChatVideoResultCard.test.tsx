import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChatVideoResultCard } from './ChatVideoResultCard';

describe('ChatVideoResultCard', () => {
  it('renders a 2.40:1 player with scrubber, meta and next actions', async () => {
    const onApprove = vi.fn();
    render(
      <ChatVideoResultCard
        title='Deep End Visualizer'
        src='https://x.invalid/clip.mp4'
        durationSec={95}
        actions={[{ id: 'approve', label: 'Approve', onSelect: onApprove }]}
      />
    );
    const card = screen.getByTestId('chat-video-result');
    expect(
      (card.querySelector('[style*="aspect-ratio"]') as HTMLElement).style
        .aspectRatio
    ).toBe('2.4 / 1');
    expect(
      screen.getByRole('slider', { name: 'Scrub Deep End Visualizer' })
    ).toBeEnabled();
    expect(card).toHaveTextContent('Deep End Visualizer');
    expect(card).toHaveTextContent('1:35 · 2.40:1');
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onApprove).toHaveBeenCalledTimes(1);
  });

  it('disables the scrubber without a real duration and renders no empty action row', () => {
    render(
      <ChatVideoResultCard
        title='Clip'
        src='https://x.invalid/clip.mp4'
        durationSec={0}
      />
    );
    expect(screen.getByRole('slider')).toBeDisabled();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

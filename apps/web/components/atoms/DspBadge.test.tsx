import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DspBadge, DspBadgeStack, toDspBadgeItems } from './DspBadge';

const entry = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`[data-stack-entry="${id}"]`);

describe('DspBadgeStack', () => {
  it('stacks marks, names the last visible DSP and counts the rest', () => {
    const { container } = render(
      <DspBadgeStack
        providers={['spotify', 'apple_music', 'deezer', 'tidal', 'qobuz']}
      />
    );

    expect(
      screen.getByRole('group', {
        name: 'Spotify, Apple Music, Deezer, Tidal, Qobuz',
      })
    ).toHaveAttribute('data-muted', 'true');
    expect(entry(container, 'deezer')).toHaveAttribute('data-expanded', 'true');
    expect(
      screen.getByRole('button', { name: 'Show 2 more' })
    ).toHaveTextContent('+2');
  });

  it('slides out the hovered DSP name', () => {
    const { container } = render(
      <DspBadgeStack providers={['spotify', 'apple_music', 'deezer']} />
    );
    const apple = entry(container, 'apple_music');
    if (!apple) throw new Error('missing Apple Music entry');
    fireEvent.pointerEnter(apple, { pointerType: 'mouse' });
    expect(apple).toHaveAttribute('data-expanded', 'true');
  });

  it('dedupes providers and marks disabled ones', () => {
    const items = toDspBadgeItems(['spotify', 'spotify', 'tidal'], ['tidal']);
    expect(items.map(item => item.id)).toEqual(['spotify', 'tidal']);
    expect(items[1].disabled).toBe(true);
  });
});

describe('DspBadge', () => {
  it('renders one named chip that hugs its content', () => {
    render(<DspBadge provider='apple_music' />);
    const group = screen.getByRole('group', { name: 'Apple Music' });
    expect(group).toHaveAttribute('data-width', 'auto');
    expect(screen.getByText('Apple Music')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  DspBadge,
  DspBadgeStack,
  DspStatusBadgeStack,
  toDspBadgeItems,
  toDspStatusBadgeItems,
} from './DspBadge';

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

describe('DspStatusBadgeStack', () => {
  it('sorts live first and maps status to tone and fade', () => {
    const items = toDspStatusBadgeItems([
      { id: 'tidal', label: 'TIDAL', status: 'missing' },
      { id: 'deezer', label: 'Deezer', status: 'error' },
      { id: 'spotify', label: 'Spotify', status: 'live' },
      { id: 'apple_music', label: 'Apple Music', status: 'pending' },
      { id: 'spotify', label: 'Spotify', status: 'live' },
    ]);
    expect(items.map(item => item.id)).toEqual([
      'spotify',
      'deezer',
      'apple_music',
      'tidal',
    ]);
    expect(items[1].tone).toBe('error');
    expect(items[2].tone).toBe('warning');
    expect(items[3].disabled).toBe(true);
    expect(items.map(item => item.description)).toEqual([
      'Live',
      'Error',
      'Pending',
      'Missing',
    ]);
  });

  it('keeps a neutral dot for keys outside the provider config', () => {
    const [item] = toDspStatusBadgeItems([
      { id: 'not_a_dsp', label: 'Mystery', status: 'live' },
    ]);
    expect(item.icon).toBeUndefined();
  });

  it('renders a compact table stack with the overflow count', () => {
    render(
      <DspStatusBadgeStack
        entries={[
          { id: 'spotify', label: 'Spotify', status: 'live' },
          { id: 'apple_music', label: 'Apple Music', status: 'live' },
          { id: 'deezer', label: 'Deezer', status: 'live' },
          { id: 'tidal', label: 'TIDAL', status: 'missing' },
        ]}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Show 1 more' })
    ).toHaveTextContent('+1');
  });

  it('has no axe violations with overflow and every status', async () => {
    const { container } = render(
      <DspStatusBadgeStack
        entries={[
          { id: 'spotify', label: 'Spotify', status: 'live' },
          { id: 'apple_music', label: 'Apple Music', status: 'pending' },
          { id: 'deezer', label: 'Deezer', status: 'error' },
          { id: 'tidal', label: 'TIDAL', status: 'missing' },
        ]}
      />
    );
    await expectNoA11yViolations(container);
  });
});

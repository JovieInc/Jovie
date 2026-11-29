import { fireEvent, render, screen } from '@testing-library/react';
import { Sparkles } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { ActivityHoverRow } from './ActivityHoverRow';

describe('ActivityHoverRow', () => {
  it('renders the label, meta, and icon', () => {
    render(
      <ActivityHoverRow
        icon={Sparkles}
        label='Canvas regenerated'
        meta='2m ago'
      />
    );
    expect(screen.getByText('Canvas regenerated')).toBeInTheDocument();
    const meta = screen.getByText('2m ago');
    expect(meta).toBeInTheDocument();
    expect(meta).toHaveClass('tracking-normal');
    expect(meta).not.toHaveClass('uppercase');
    expect(meta).not.toHaveClass('capitalize');
    expect(meta.className).not.toMatch(/tracking-\[/);
    expect(screen.getByRole('button')).toHaveClass('h-8');
  });

  it('shows the running indicator only when running is true', () => {
    const { container, rerender } = render(
      <ActivityHoverRow icon={Sparkles} label='L' meta='M' />
    );
    expect(container.querySelector('.anim-calm-breath')).toBeNull();
    rerender(<ActivityHoverRow icon={Sparkles} label='L' meta='M' running />);
    expect(container.querySelector('.anim-calm-breath')).not.toBeNull();
  });

  it('applies the danger tone classes when danger is set', () => {
    const { container } = render(
      <ActivityHoverRow
        icon={Sparkles}
        label='Deleted release'
        meta='now'
        danger
      />
    );
    expect(container.firstElementChild?.className).toContain('text-error-text');
  });

  it('fires onClick when the row is clicked', () => {
    const onClick = vi.fn();
    render(
      <ActivityHoverRow icon={Sparkles} label='L' meta='M' onClick={onClick} />
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('ActivityHoverRow muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(
      <ActivityHoverRow
        icon={Sparkles}
        label='Canvas regenerated'
        meta='2m ago'
      />
    );
    expectTertiaryNotQuaternary();
  });
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { DropDateChip, normalizeDropDateLabel } from './DropDateChip';

describe('normalizeDropDateLabel', () => {
  it('collapses year-plus day counts and leaves other labels alone', () => {
    expect(normalizeDropDateLabel('730d ago')).toBe('2y ago');
    expect(normalizeDropDateLabel('12d ago')).toBe('12d ago');
    expect(normalizeDropDateLabel('Drops in 4 days')).toBe('Drops in 4 days');
  });
});

describe('DropDateChip', () => {
  it('renders the provided label', () => {
    render(<DropDateChip label='Released Mar 12' tone='past' />);
    expect(screen.getByText('Released Mar 12')).toBeInTheDocument();
  });

  it('collapses raw multi-year day counts to years', () => {
    render(<DropDateChip label='2193d ago' tone='past' />);
    expect(screen.getByText('6y ago')).toBeInTheDocument();
    expect(screen.queryByText('2193d ago')).not.toBeInTheDocument();
  });

  it('preserves compact date casing instead of forcing uppercase labels', () => {
    const { container } = render(<DropDateChip label='2y ago' tone='past' />);

    const chip = container.firstElementChild as HTMLElement;
    expect(screen.getByText('2y ago')).toBeInTheDocument();
    expect(chip.className).not.toContain('uppercase');
    expect(chip.className).not.toContain('tracking-[');
  });

  it('lights up in the accent tone when tone is soon', () => {
    const { container } = render(
      <DropDateChip label='Drops in 4 days' tone='soon' />
    );
    expect((container.firstElementChild as HTMLElement).className).toContain(
      'bg-accent/10'
    );
  });

  it('stays neutral when tone is past or future', () => {
    const past = render(<DropDateChip label='Released Jan 1' tone='past' />);
    expect(
      (past.container.firstElementChild as HTMLElement).className
    ).not.toContain('bg-accent/10');
    past.unmount();

    const future = render(<DropDateChip label='Drops Jun 20' tone='future' />);
    expect(
      (future.container.firstElementChild as HTMLElement).className
    ).not.toContain('bg-accent/10');
  });
});

describe('DropDateChip accent-text token', () => {
  it('tints the soon calendar icon with accent-text and no cyan palette class', () => {
    const { container } = render(
      <DropDateChip label='Drops in 4 days' tone='soon' />
    );
    const icon = container.querySelector('svg');
    expect(icon).toHaveClass('text-accent-text/80');
    expect(container.innerHTML).not.toContain('cyan-');
  });
});

describe('DropDateChip muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<DropDateChip label='Released Mar 12' tone='past' />);
    expectTertiaryNotQuaternary();
  });
});

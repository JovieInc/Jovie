import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { type ReleaseStatus, StatusBadge } from './StatusBadge';

describe('shell StatusBadge', () => {
  it.each<[ReleaseStatus, string]>([
    ['announced', 'Announced'],
    ['draft', 'Draft'],
    ['hidden', 'Hidden'],
    ['live', 'Live'],
    ['scheduled', 'Scheduled'],
  ])('preserves %s label casing and chip geometry', (status, label) => {
    const { container } = render(<StatusBadge status={status} />);

    expect(screen.getByText(label)).toBeInTheDocument();
    expect((container.firstElementChild as HTMLElement).className).toContain(
      'h-5'
    );
    expect(screen.getByText(label)).toHaveClass('tracking-normal');
    expect(screen.getByText(label)).not.toHaveClass('uppercase');
    expect(screen.getByText(label).className).not.toMatch(/tracking-\[/);
  });
});

describe('shell StatusBadge dot tokens', () => {
  it('keeps the scheduled and announced dots on warning and accent tokens', () => {
    const { container, rerender } = render(<StatusBadge status='scheduled' />);
    expect(container.querySelector('.bg-warning\\/70')).toBeInTheDocument();
    rerender(<StatusBadge status='announced' />);
    expect(container.querySelector('.bg-accent\\/75')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/(amber|cyan)-\d|bg-white/);
  });
});

describe('StatusBadge muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<StatusBadge status='hidden' />);
    expectTertiaryNotQuaternary();
  });
});

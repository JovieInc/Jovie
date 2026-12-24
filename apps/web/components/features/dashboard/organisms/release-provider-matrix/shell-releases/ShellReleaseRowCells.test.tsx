import { render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import type { ShellReleaseColumn } from './ShellReleaseRow';
import {
  ShellReleaseDateText,
  ShellReleaseStatusCell,
  useShellReleaseHiddenColumns,
} from './ShellReleaseRowCells';

function release(weeklyStreams?: number): ReleaseViewModel {
  return { id: 'r', title: 'R', weeklyStreams } as ReleaseViewModel;
}

describe('ShellReleaseStatusCell', () => {
  it.each([
    ['live', 'Live', 'positive'],
    ['scheduled', 'Scheduled', 'attention'],
    ['announced', 'Announced', 'info'],
    ['draft', 'Draft', 'neutral'],
  ] as const)('renders %s as a quiet dot plus text', (status, label, tone) => {
    render(<ShellReleaseStatusCell status={status} />);
    const cell = screen.getByText(label).closest('[data-status-cell]');
    expect(cell?.getAttribute('data-status-cell')).toBe(tone);
    expect(cell?.className).not.toMatch(/\b(?:border|rounded|bg-)/);
  });
});

describe('ShellReleaseDateText', () => {
  it('renders plain tertiary text with no chip chrome or icon', () => {
    render(<ShellReleaseDateText tone='past' label='2193d ago' />);
    const date = screen.getByTestId('shell-release-date');
    expect(date.textContent).toBe('6y ago');
    expect(date.className).toContain('text-tertiary-token');
    expect(date.className).not.toMatch(/\b(?:border|rounded|bg-)/);
    expect(date.querySelector('svg')).toBeNull();
  });

  it('keeps the accent text for imminent drops', () => {
    render(<ShellReleaseDateText tone='soon' label='Drops in 4 days' />);
    expect(screen.getByTestId('shell-release-date').className).toContain(
      'text-accent-text'
    );
  });
});

describe('useShellReleaseHiddenColumns', () => {
  const none: ReadonlySet<ShellReleaseColumn> = new Set();

  it('hides clicks while no release has clicks', () => {
    const { result } = renderHook(() =>
      useShellReleaseHiddenColumns([release(), release(0)], none)
    );
    expect(result.current.has('clicks')).toBe(true);
  });

  it('shows clicks once any release has clicks', () => {
    const { result } = renderHook(() =>
      useShellReleaseHiddenColumns([release(), release(4)], none)
    );
    expect(result.current.has('clicks')).toBe(false);
  });

  it('keeps the Display menu choices', () => {
    const menu: ReadonlySet<ShellReleaseColumn> = new Set(['status']);
    const { result } = renderHook(() =>
      useShellReleaseHiddenColumns([release(4)], menu)
    );
    expect(result.current).toBe(menu);
  });
});

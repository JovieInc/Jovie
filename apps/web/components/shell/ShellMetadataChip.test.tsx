import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { Calendar } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { ShellMetadataChip } from './ShellMetadataChip';

describe('ShellMetadataChip', () => {
  it('renders compact shell metadata with the shared row-chip geometry', () => {
    const { container } = render(<ShellMetadataChip>Live</ShellMetadataChip>);

    const chip = container.firstElementChild as HTMLElement;
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(chip.className).toContain('h-5');
    expect(chip.className).toContain('rounded');
  });

  it('supports icon and dot adornments without adding interactive styling', () => {
    const { container } = render(
      <ShellMetadataChip
        icon={<Calendar data-testid='calendar-icon' className='h-2.5 w-2.5' />}
        dotClassName='bg-white/35'
      >
        Launches Apr 27
      </ShellMetadataChip>
    );

    expect(screen.getByTestId('calendar-icon')).toBeInTheDocument();
    expect(container.querySelector('.bg-white\\/35')).toBeInTheDocument();
    expect(
      (container.firstElementChild as HTMLElement).className
    ).not.toContain('hover:');
  });
});

describe('JOV-5466 token retire', () => {
  it('does not keep retired --linear-app-* tokens', () => {
    const source = readFileSync(
      resolve(__dirname, './ShellMetadataChip.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/--linear-app-/);
  });
});

describe('JOV-6773 red drift', () => {
  it('renders the danger tone with primary-token text for contrast', () => {
    const { container } = render(
      <ShellMetadataChip tone='danger'>Overdue</ShellMetadataChip>
    );
    const chip = container.firstElementChild as HTMLElement;
    expect(chip.className).toContain('text-primary-token');
    expect(chip.className).not.toMatch(/\bred-\d/);
  });

  it('does not keep raw red-* tone classes in source', () => {
    const source = readFileSync(
      resolve(__dirname, './ShellMetadataChip.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/\bred-\d/);
  });
});

describe('semantic tone tokens', () => {
  it('draws the soon and warning tones with accent and warning tokens', () => {
    const { container, rerender } = render(
      <ShellMetadataChip tone='soon'>Soon</ShellMetadataChip>
    );
    const chip = () => container.firstElementChild as HTMLElement;
    expect(chip()).toHaveClass('border-accent/40', 'bg-accent/10');
    rerender(<ShellMetadataChip tone='warning'>Late</ShellMetadataChip>);
    expect(chip()).toHaveClass('border-warning/20', 'bg-warning/5');
    expect(chip().className).not.toMatch(/(cyan|amber)-\d/);
  });
});

describe('ShellMetadataChip muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<ShellMetadataChip>Live</ShellMetadataChip>);
    expectTertiaryNotQuaternary();
  });
});

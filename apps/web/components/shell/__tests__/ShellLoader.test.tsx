import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShellLoader } from '../ShellLoader';

describe('ShellLoader', () => {
  it('renders the bloom phase with the mark visible', () => {
    const { container } = render(<ShellLoader phase='bloom' />);
    expect(container.firstChild).toBeInTheDocument();
    const root = container.firstChild as HTMLElement;
    expect(root.getAttribute('aria-hidden')).toBe('true');
    // The canvas is the page token, not a literal colour.
    expect(root.getAttribute('class') ?? '').toContain('bg-page');
    expect(root.style.opacity).toBe('1');
    const mark = root.firstElementChild as HTMLElement;
    expect(mark.style.transform).toBe('scale(1)');
    expect(mark.style.opacity).toBe('1');
  });

  it('renders the mark from the molecules/JovieMarkSpark owner', () => {
    const { container } = render(<ShellLoader phase='bloom' />);
    const artwork = container.querySelector('svg');
    expect(artwork).not.toBeNull();
    expect(artwork?.getAttribute('viewBox')).toBe('0 0 100 100');
  });

  it('renders the reveal phase with the overlay fading out and scaling up', () => {
    const { container } = render(<ShellLoader phase='reveal' />);
    const root = container.firstChild as HTMLElement;
    expect(root.style.opacity).toBe('0');
    const mark = root.firstElementChild as HTMLElement;
    expect(mark.style.transform).toBe('scale(1.08)');
    expect(mark.style.opacity).toBe('0');
  });

  it('returns null when phase is done', () => {
    const { container } = render(<ShellLoader phase='done' />);
    expect(container.firstChild).toBeNull();
  });

  it('merges custom className with the base classes (preserves core behavior)', () => {
    const { container } = render(
      <ShellLoader phase='bloom' className='my-custom-overlay' />
    );
    const root = container.firstChild as HTMLElement;
    const cls = root.getAttribute('class') ?? '';
    expect(cls).toContain('my-custom-overlay');
    // Base classes must remain — pointer-events-none is core to loader behavior.
    expect(cls).toContain('pointer-events-none');
    expect(cls).toContain('fixed');
  });
});

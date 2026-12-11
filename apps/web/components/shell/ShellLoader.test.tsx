import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ShellLoader } from './ShellLoader';

describe('ShellLoader', () => {
  it('holds the mark on the page canvas during the bloom', () => {
    const { container } = render(<ShellLoader phase='bloom' />);
    const overlay = container.firstElementChild as HTMLElement | null;
    expect(overlay).not.toBeNull();
    expect(overlay).toHaveClass('bg-page');
    expect(overlay?.style.opacity).toBe('1');
    expect(overlay?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders the mark from the molecules/JovieMarkSpark owner', () => {
    const { container } = render(<ShellLoader phase='bloom' />);
    const artwork = container.querySelector('svg');
    expect(artwork).not.toBeNull();
    expect(artwork?.getAttribute('viewBox')).toBe('0 0 100 100');
  });

  it('fades the canvas and scales the mark during the reveal', () => {
    const { container } = render(<ShellLoader phase='reveal' />);
    const overlay = container.firstElementChild as HTMLElement | null;
    expect(overlay?.style.opacity).toBe('0');
    const mark = overlay?.firstElementChild as HTMLElement | null;
    expect(mark?.style.transform).toBe('scale(1.08)');
    expect(mark?.style.opacity).toBe('0');
  });

  it('renders nothing once the shell is interactive', () => {
    const { container } = render(<ShellLoader phase='done' />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has no axe violations', async () => {
    const { container } = render(<ShellLoader phase='bloom' />);
    await expectNoA11yViolations(container);
  });
});

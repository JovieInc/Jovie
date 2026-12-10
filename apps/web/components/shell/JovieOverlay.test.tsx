import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { JovieOverlay } from './JovieOverlay';

describe('JovieOverlay', () => {
  it('is inert and hidden from assistive technology while not listening', () => {
    const { container } = render(<JovieOverlay listening={false} />);
    const topLevel = [...container.children].map(node =>
      node.getAttribute('aria-hidden')
    );
    expect(topLevel).toEqual(['true', 'true']);
  });

  it('exposes the listening panel and waveform while listening', () => {
    const { container } = render(<JovieOverlay listening />);
    expect(container.textContent).toContain('Listening');
    // 32 decorative bars animate only while active.
    const bars = container.querySelectorAll<HTMLElement>('.bg-accent\\/85');
    expect(bars).toHaveLength(32);
    expect(bars[0]?.style.animation).toContain('dict-bar');
  });

  it('does not animate the bars when not listening', () => {
    const { container } = render(<JovieOverlay listening={false} />);
    const bars = container.querySelectorAll<HTMLElement>('.bg-accent\\/85');
    expect(bars).toHaveLength(32);
    expect(bars[0]?.style.animation).toBe('none');
  });

  it('has no axe violations when listening', async () => {
    const { container } = render(<JovieOverlay listening />);
    await expectNoA11yViolations(container);
  });
});

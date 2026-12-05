import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DemoDesignStudioShowcase } from './DemoDesignStudioShowcase';

describe('DemoDesignStudioShowcase layout guards', () => {
  it('fills the viewport so a showcase shell is never a short strip', () => {
    render(
      <DemoDesignStudioShowcase
        itemId='music-ai-command-surface'
        testId='showcase-fill'
      />
    );
    const root = screen.getByTestId('showcase-fill');
    expect(root.className).toContain('min-h-screen');
    expect(root.className).toContain('flex-col');
    expect(root.className).toContain('[&>*]:flex-1');
  });

  it('keeps the command palette in flow so it never covers the prompt text', () => {
    render(
      <DemoDesignStudioShowcase
        itemId='music-ai-command-surface'
        testId='showcase-palette'
      />
    );
    const palette = screen.getByTestId('music-ai-command-palette');
    expect(palette.className).not.toMatch(/(^|\s)absolute(\s|$)/);
    expect(palette.className).toContain('mt-auto');
    expect(
      screen.getByText('Search artist Sora Vale and track Midnight Static.')
    ).toBeInTheDocument();
  });

  it('shows real artwork in the library showcase, never gradient placeholders', () => {
    const { container } = render(
      <DemoDesignStudioShowcase itemId='library-view' testId='showcase-lib' />
    );
    expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(3);
    expect(container.innerHTML).not.toContain('bg-gradient-to-br');
  });
});

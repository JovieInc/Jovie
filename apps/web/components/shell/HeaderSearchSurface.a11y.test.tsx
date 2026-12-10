import { describe, expect, it, vi } from 'vitest';
import type { HeaderSearchAdapter } from '@/contexts/HeaderActionsContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { HeaderSearchSurface } from './HeaderSearchSurface';

const adapter = {
  key: 'a11y-trigger',
  pills: [],
  onPillsChange: () => undefined,
  artistOptions: [],
  titleOptions: [],
  albumOptions: [],
  totalCount: 0,
  visibleCount: 0,
  triggerLabel: 'Search Releases',
} satisfies HeaderSearchAdapter;

describe('HeaderSearchSurface accessibility and trigger atom', () => {
  it('keeps the closed trigger on the compact header height', () => {
    const closed = render(
      <HeaderSearchSurface
        adapter={adapter}
        isOpen={false}
        onOpen={vi.fn()}
        onClose={vi.fn()}
      />
    );

    const trigger = closed.getByRole('button', { name: 'Search' });
    expect(trigger.className).toContain('h-7');
    expect(trigger.className).toContain('min-h-7');
    expect(trigger.className).toContain('justify-start');
    expect(trigger.className).toContain('text-left');
    expect(trigger.className).toContain('duration-subtle');
    expect(trigger.className).toContain('ease-subtle');
    expect(trigger.className).not.toContain('duration-cinematic');
  });

  it('has no axe violations in the closed trigger', async () => {
    const closed = render(
      <HeaderSearchSurface isOpen={false} onOpen={vi.fn()} onClose={vi.fn()} />
    );
    await expectNoA11yViolations(closed.container);
  });

  it('has no axe violations in the open field', async () => {
    const open = render(
      <HeaderSearchSurface isOpen onOpen={vi.fn()} onClose={vi.fn()} />
    );
    await expectNoA11yViolations(open.container);
  });

  it('renders the closed trigger on the headless PlainButton atom', () => {
    const closed = render(
      <HeaderSearchSurface isOpen={false} onOpen={vi.fn()} onClose={vi.fn()} />
    );
    const trigger = closed.getByRole('button', { name: 'Search' });
    expect(trigger).toHaveAttribute('data-slot', 'plain-button');
    expect(trigger).toHaveAttribute('type', 'button');
    expect(trigger).toHaveAttribute('data-app-search-trigger', 'true');
  });
});

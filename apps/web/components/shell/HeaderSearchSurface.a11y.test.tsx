import { describe, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';
import { HeaderSearchSurface } from './HeaderSearchSurface';

describe('HeaderSearchSurface accessibility', () => {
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
});

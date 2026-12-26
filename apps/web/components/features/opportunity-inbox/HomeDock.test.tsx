import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomeDock } from './HomeDock';

it('replaces the contents of a single dock without adding a scroll region', () => {
  const { container, rerender } = render(
    <HomeDock>
      <span>Loading</span>
    </HomeDock>
  );
  const dock = container.firstElementChild;
  rerender(
    <HomeDock>
      <input aria-label='Ask Jovie' />
    </HomeDock>
  );
  expect(container.firstElementChild).toBe(dock);
  expect(dock).toHaveClass('sticky', 'mt-auto');
  expect(dock?.className).not.toMatch(/overflow/);
  expect(screen.queryByText('Loading')).toBeNull();
  expect(dock?.firstElementChild).toBe(screen.getByRole('textbox'));
});

it('keeps long content accessible in an RTL composer', async () => {
  const question = 'هل يمكنك مساعدتي في التخطيط لإصداري القادم؟'.repeat(5);
  const { container } = render(
    <main dir='rtl'>
      <HomeDock>
        <input aria-label='Ask Jovie' defaultValue={question} />
      </HomeDock>
    </main>
  );
  expect(screen.getByRole('textbox')).toHaveValue(question);
  await expectNoA11yViolations(container);
});

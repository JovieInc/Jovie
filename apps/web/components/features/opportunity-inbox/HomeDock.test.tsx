import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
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

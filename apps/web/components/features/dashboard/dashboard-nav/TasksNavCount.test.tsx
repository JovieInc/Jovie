import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TasksNavCount } from './TasksNavCount';

describe('TasksNavCount', () => {
  it('shows the real open-task count, axe-clean', async () => {
    const { container } = render(<TasksNavCount count={4} />);
    await expectNoA11yViolations(container);
    expect(screen.getByTestId('tasks-nav-count')).toHaveTextContent('4');
  });

  it.each([
    [1, '1 open task'],
    [2, '2 open tasks'],
  ] as const)('announces %i with the correct noun', (count, label) => {
    render(<TasksNavCount count={count} />);
    expect(screen.getByTestId('tasks-nav-count').textContent).toBe(label);
  });

  it('renders nothing at zero', () => {
    const { container } = render(<TasksNavCount count={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});

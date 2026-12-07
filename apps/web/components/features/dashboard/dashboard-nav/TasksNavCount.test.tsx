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

  it('renders nothing at zero', () => {
    const { container } = render(<TasksNavCount count={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});

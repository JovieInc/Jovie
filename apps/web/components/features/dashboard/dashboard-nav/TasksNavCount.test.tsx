import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TasksNavCount } from './TasksNavCount';

describe('TasksNavCount', () => {
  it('shows the real open-task count', () => {
    render(<TasksNavCount count={4} />);
    expect(screen.getByTestId('tasks-nav-count')).toHaveTextContent('4');
  });

  it('renders nothing at zero', () => {
    const { container } = render(<TasksNavCount count={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});

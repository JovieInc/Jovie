import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TaskAssigneeLeadingVisual } from './use-task-actions';

describe('TaskAssigneeLeadingVisual', () => {
  it('shows Jovie when the task is delegated to the built-in agent', () => {
    render(<TaskAssigneeLeadingVisual assigneeKind='jovie' />);

    expect(screen.getByRole('img', { name: 'Jovie' })).toBeVisible();
  });
});

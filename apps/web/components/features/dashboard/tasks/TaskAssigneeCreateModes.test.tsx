import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TaskAssigneeCreateModes } from './TaskAssigneeCreateModes';

describe('TaskAssigneeCreateModes', () => {
  it('does not add a collaborator without a name', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <TaskAssigneeCreateModes
          submode='add-person'
          setSubmode={vi.fn()}
          onSelect={onSelect}
          onOpenChange={vi.fn()}
        />
      </QueryClientProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add & Assign' }));

    expect(onSelect).not.toHaveBeenCalled();
  });
});

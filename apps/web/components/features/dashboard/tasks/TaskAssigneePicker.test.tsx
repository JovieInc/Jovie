import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TaskAssigneePicker } from './TaskAssigneePicker';

describe('TaskAssigneePicker', () => {
  it('assigns Jovie from the directory', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(
      <QueryClientProvider client={new QueryClient()}>
        <TaskAssigneePicker
          open
          onOpenChange={vi.fn()}
          value={{ assigneeKind: 'human', label: 'Me' }}
          directory={undefined}
          onSelect={onSelect}
          trigger={<button type='button'>Assign</button>}
        />
      </QueryClientProvider>
    );

    await user.click(screen.getByRole('button', { name: /Jovie/ }));

    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ assigneeKind: 'jovie', label: 'Jovie' })
    );
  });
});

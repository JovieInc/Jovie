import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createDemoTask } from '@/lib/tasks/fixtures/task-sections';
import { buildTaskActivity, TaskActivity } from './TaskActivity';

describe('buildTaskActivity', () => {
  it('lists only steps the task stores, newest first', () => {
    const task = createDemoTask({
      id: 'done',
      title: 'Done',
      status: 'done',
      createdAt: new Date('2027-01-02T12:00:00.000Z'),
      startedAt: new Date('2027-01-05T12:00:00.000Z'),
      completedAt: new Date('2027-01-09T12:00:00.000Z'),
    });

    expect(buildTaskActivity(task).map(entry => entry.id)).toEqual([
      'closed',
      'started',
      'added',
    ]);
  });

  it('shows Jovie at work without inventing a day', () => {
    const task = createDemoTask({
      id: 'jovie',
      title: 'Jovie',
      assigneeKind: 'jovie',
      agentStatus: 'awaiting_review',
    });

    const [first] = buildTaskActivity(task);
    expect(first?.id).toBe('jovie');
    expect(first?.day).toBeNull();
  });
});

describe('TaskActivity', () => {
  it('renders one line per stored step', () => {
    render(<TaskActivity task={createDemoTask({ id: 'new', title: 'New' })} />);

    const activity = screen.getByRole('region', { name: 'Activity' });
    expect(within(activity).getAllByRole('listitem')).toHaveLength(1);
    expect(activity).toHaveTextContent('Added to your tasks');
  });
});

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoManyYours } from '@/lib/tasks/fixtures/task-sections';
import type { TaskView } from '@/lib/tasks/types';
import { TaskLineDensityContext, TaskLineRow } from './TaskListRow';
import { useTaskCompletion } from './useTaskCompletion';

const tasks = createDemoManyYours(3)
  .slice(0, 3)
  .map(task => ({
    ...task,
    status: 'in_progress' as const,
    mutationVersion: 7,
  }));
const write = vi.fn(
  async ({
    taskId,
    data,
  }: {
    taskId: string;
    data: { status: TaskView['status'] };
  }) => ({
    ...tasks.find(task => task.id === taskId)!,
    status: data.status,
    mutationVersion: 12,
  })
);
const failure = vi.fn();
function List({
  rows = tasks,
  index = false,
}: {
  rows?: TaskView[];
  index?: boolean;
}) {
  const completion = useTaskCompletion(write, failure, rows);
  return (
    <TaskLineDensityContext.Provider value={index ? 'index' : 'full'}>
      <div data-task-list=''>
        {completion.project(rows).map(task => (
          <TaskLineRow
            key={task.id}
            task={task}
            variant='yours'
            onOpen={vi.fn()}
            completion={completion}
          />
        ))}
      </div>
    </TaskLineDensityContext.Provider>
  );
}
function row(i: number) {
  return within(screen.getByTestId('task-line-row-' + tasks[i].id));
}
function finish(i: number) {
  fireEvent.click(row(i).getByRole('button', { name: /Mark Done/ }));
}
async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}
describe('finishing a task', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it.each([390, 1440])(
    'writes immediately and reloads from saved status inside four seconds at %i',
    async width => {
      vi.stubGlobal('innerWidth', width);
      const view = render(<List index={width === 1440} />);
      finish(0);
      expect(write).toHaveBeenCalledWith({
        taskId: tasks[0].id,
        data: { status: 'done', expectedMutationVersion: 7 },
      });
      expect(screen.getByRole('status')).toHaveTextContent(
        'Done. Undo available'
      );
      await advance(100);
      const saved = await write.mock.results[0].value;
      view.unmount();
      render(
        <List
          rows={[saved, ...tasks.slice(1)].filter(t => t.status !== 'done')}
        />
      );
      expect(screen.queryByText(tasks[0].title)).toBeNull();
      expect(screen.queryByText('Undo')).toBeNull();
    }
  );
  it('queues Undo behind the acknowledgement and keeps the original position', async () => {
    const response = Promise.withResolvers<Awaited<ReturnType<typeof write>>>();
    write.mockReturnValueOnce(response.promise);
    const view = render(<List />);
    finish(0);
    view.rerender(<List rows={tasks.slice(1)} />);
    fireEvent.click(screen.getByText('Undo'));
    expect(write).toHaveBeenCalledTimes(1);
    response.resolve({ ...tasks[0], status: 'done', mutationVersion: 13 });
    await advance(1);
    expect(write).toHaveBeenLastCalledWith({
      taskId: tasks[0].id,
      data: { status: 'in_progress', expectedMutationVersion: 13 },
    });
    view.rerender(<List />);
    expect(screen.getAllByTestId(/^task-line-row/)[0]).toHaveTextContent(
      tasks[0].title
    );
  });
  it('restores a failed save and reports it', async () => {
    write.mockRejectedValueOnce(new Error('offline'));
    render(<List />);
    finish(0);
    await advance(1);
    expect(failure).toHaveBeenCalledOnce();
    expect(screen.queryByText('Undo')).toBeNull();
    expect(row(0).getByRole('button', { name: /Mark Done/ })).toBeEnabled();
  });
  it('holds independent clocks during hover and keyboard focus, with a plain reduced motion swap', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const view = render(<List />);
    finish(0);
    await advance(1000);
    const first = screen.getByTestId('task-line-row-' + tasks[0].id);
    fireEvent.pointerEnter(first, { pointerType: 'mouse' });
    finish(1);
    view.rerender(<List rows={tasks.slice(2)} />);
    await advance(4000);
    expect(screen.getAllByText('Undo')).toHaveLength(1);
    act(() => screen.getByText('Undo').focus());
    fireEvent.pointerLeave(first);
    await advance(5000);
    expect(first).toBeInTheDocument();
    act(() => screen.getByText('Undo').blur());
    await advance(2999);
    expect(first).toBeInTheDocument();
    await advance(1);
    expect(first).not.toBeInTheDocument();
  });
  it('moves keyboard focus, folds for 250 ms and keeps the next title focused', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const view = render(<List />);
    finish(0);
    const next = row(1).getByRole('button', { name: /^Check in with venue 2/ });
    expect(next).toHaveFocus();
    view.rerender(<List rows={tasks.slice(1)} />);
    await advance(3999);
    expect(screen.getByText('Undo')).toBeEnabled();
    await advance(1);
    expect(screen.getByTestId('task-line-row-' + tasks[0].id)).toHaveAttribute(
      'data-completion',
      'folding'
    );
    await advance(250);
    expect(screen.queryByText(tasks[0].title)).toBeNull();
    expect(next).toHaveFocus();
  });
  it('shows server state if the restoring write fails', async () => {
    const view = render(<List />);
    finish(0);
    await advance(1);
    view.rerender(<List rows={tasks.slice(1)} />);
    write.mockRejectedValueOnce(new Error('version conflict'));
    fireEvent.click(screen.getByText('Undo'));
    await advance(1);
    expect(failure).toHaveBeenCalledOnce();
    expect(screen.queryByText(tasks[0].title)).toBeNull();
  });
  it('leaves approvals alone', () => {
    render(<List rows={[{ ...tasks[0], agentStatus: 'awaiting_review' }]} />);
    expect(screen.queryByRole('button', { name: /Mark Done/ })).toBeNull();
  });
});

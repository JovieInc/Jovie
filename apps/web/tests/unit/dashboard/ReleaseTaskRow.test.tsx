import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReleaseTaskCompactRow } from '@/components/features/dashboard/release-tasks/ReleaseTaskCompactRow';
import { ReleaseTaskRow } from '@/components/features/dashboard/release-tasks/ReleaseTaskRow';
import { ReleaseTaskCheckbox } from '@/components/features/dashboard/release-tasks/ReleaseTaskRowPrimitives';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';

function createTask(overrides: Partial<ReleaseTaskView> = {}): ReleaseTaskView {
  return {
    id: 'task_1',
    releaseId: 'release_1',
    creatorProfileId: 'profile_1',
    templateItemId: 'template_1',
    title: 'Pitch playlist editors',
    description: null,
    explainerText: null,
    learnMoreUrl: null,
    videoUrl: null,
    category: 'Marketing',
    status: 'todo',
    priority: 'medium',
    position: 1,
    assigneeType: 'human',
    assigneeUserId: null,
    aiWorkflowId: null,
    dueDaysOffset: 3,
    dueDate: new Date('2026-06-01T00:00:00.000Z'),
    completedAt: null,
    metadata: null,
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    updatedAt: new Date('2026-05-01T00:00:00.000Z'),
    ...overrides,
  };
}

vi.mock('@/lib/queries/useReleaseTaskMutations', () => ({
  useDeleteTaskMutation: () => ({ mutateAsync: vi.fn() }),
  useUpdateTaskMutation: () => ({ mutate: vi.fn() }),
}));
describe('ReleaseTaskRow', () => {
  it('renders the full row through the shared shell list row frame', () => {
    const { container } = render(
      <ReleaseTaskRow task={createTask()} onToggle={vi.fn()} />
    );

    expect(
      container.querySelectorAll('[data-shell-list-row="true"]')
    ).toHaveLength(1);
    const row = container.querySelector('[data-shell-list-row="true"]');
    expect(row?.className).toContain('min-h-8');
    expect(row?.className).toContain('py-1');
  });

  it('toggles the shared checkbox control from the full row', () => {
    const onToggle = vi.fn();

    render(<ReleaseTaskRow task={createTask()} onToggle={onToggle} />);

    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Mark "Pitch playlist editors" as complete',
      })
    );

    expect(onToggle).toHaveBeenCalledWith('task_1', true);
  });

  it('renders the release task checkbox through the canonical control state contract', () => {
    render(
      <ReleaseTaskCheckbox
        task={createTask({ status: 'done' })}
        isDone
        onToggle={vi.fn()}
      />
    );

    const checkbox = screen.getByRole('checkbox', {
      name: 'Mark "Pitch playlist editors" as incomplete',
    });

    expect(checkbox.tagName).toBe('BUTTON');
    expect(checkbox).toHaveAttribute('data-state', 'checked');
    expect(checkbox.className).toContain('data-[state=checked]:bg-btn-primary');
    expect(checkbox.className).toContain('before:h-11');
    expect(checkbox.className).not.toContain('accent-accent');
  });

  it('disables the shared checkbox for automated tasks', () => {
    render(
      <ReleaseTaskRow
        task={createTask({ assigneeType: 'ai_workflow' })}
        onToggle={vi.fn()}
      />
    );

    expect(
      screen.getByRole('checkbox', {
        name: 'Mark "Pitch playlist editors" as complete',
      })
    ).toBeDisabled();
    expect(screen.getByText('Auto')).toBeInTheDocument();
  });
});

describe('ReleaseTaskCompactRow', () => {
  it('renders the compact row through the shared shell list row frame', () => {
    const { container } = render(
      <ReleaseTaskCompactRow
        task={createTask()}
        onNavigate={vi.fn()}
        onToggle={vi.fn()}
      />
    );

    expect(
      container.querySelectorAll('[data-shell-list-row="true"]')
    ).toHaveLength(1);
    const row = container.querySelector('[data-shell-list-row="true"]');
    expect(row?.className).toContain('min-h-7');
    expect(row?.className).toContain('py-0.5');
  });

  it('keeps compact navigation and checkbox behavior separate', () => {
    const onNavigate = vi.fn();
    const onToggle = vi.fn();

    render(
      <ReleaseTaskCompactRow
        task={createTask()}
        onNavigate={onNavigate}
        onToggle={onToggle}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Pitch playlist/ }));
    expect(onNavigate).toHaveBeenCalledWith('task_1');
    expect(onToggle).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Mark "Pitch playlist editors" as complete',
      })
    );
    expect(onToggle).toHaveBeenCalledWith('task_1', true);
  });

  it('uses the shared compact density without legacy accent hover styling', () => {
    render(
      <ReleaseTaskCompactRow
        task={createTask()}
        onNavigate={vi.fn()}
        onToggle={vi.fn()}
      />
    );

    const row = screen
      .getByRole('button', { name: /Pitch playlist/ })
      .closest('[data-shell-list-row="true"]');

    expect(row?.className).toContain('min-h-7');
    expect(
      screen.getByRole('button', { name: /Pitch playlist/ }).className
    ).not.toContain('hover:text-accent');
  });

  it('preserves automated-task disclosure while removing legacy hover', () => {
    render(
      <ReleaseTaskCompactRow
        task={createTask({ assigneeType: 'ai_workflow' })}
        onNavigate={vi.fn()}
        onToggle={vi.fn()}
      />
    );

    const taskButton = screen.getByRole('button', {
      name: /Pitch playlist.*AI/,
    });

    expect(taskButton.className).toContain('opacity-70');
    expect(taskButton.className).not.toContain('hover:text-accent');
  });
});

describe('ReleaseTaskRowPrimitives text contrast contract (JOV-8873)', () => {
  it('keeps completed task titles at full opacity', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const webRoot = process.cwd().endsWith('/apps/web')
      ? process.cwd()
      : resolve(process.cwd(), 'apps/web');
    const source = readFileSync(
      resolve(
        webRoot,
        'components/features/dashboard/release-tasks/ReleaseTaskRowPrimitives.tsx'
      ),
      'utf8'
    );
    expect(source).toContain("'text-tertiary-token line-through'");
    expect(source).not.toContain('line-through opacity-60');
  });
});

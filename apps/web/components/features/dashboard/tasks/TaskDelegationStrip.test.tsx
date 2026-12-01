import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TaskView } from '@/lib/tasks/types';
import { TaskDelegationStrip } from './TaskDelegationStrip';

const task: TaskView = {
  id: 'task-1',
  taskNumber: 12,
  creatorProfileId: 'profile-1',
  title: 'Cut the teaser',
  description: null,
  status: 'todo',
  priority: 'none',
  assigneeKind: 'contact',
  assigneeUserId: null,
  assigneeName: 'Ada Lane',
  assigneeRole: 'Video Editor',
  agentType: null,
  agentStatus: 'idle',
  agentInput: null,
  agentOutput: null,
  agentError: null,
  dueAt: null,
  releaseId: null,
  releaseTitle: null,
  parentTaskId: null,
  category: null,
  scheduledFor: null,
  startedAt: null,
  completedAt: null,
  position: 0,
  sourceTemplateId: null,
  metadata: null,
  createdAt: new Date('2026-04-01T00:00:00.000Z'),
  updatedAt: new Date('2026-04-01T00:00:00.000Z'),
};

describe('TaskDelegationStrip', () => {
  it('hands a collaborator their role and a brief', () => {
    render(
      <TaskDelegationStrip
        task={task}
        onRunWithJovie={vi.fn()}
        onApproveAgentWork={vi.fn()}
        onRequestAgentChanges={vi.fn()}
        onTakeOver={vi.fn()}
      />
    );

    expect(screen.getByText('Ada Lane')).toBeVisible();
    expect(screen.getByText('Video Editor')).toBeVisible();
    expect(screen.getByRole('button', { name: /Copy Brief/ })).toBeVisible();
  });
});

import type { TaskView } from '@/lib/tasks/types';
export function createTask(overrides: Partial<TaskView> = {}): TaskView {
  const now = new Date('2026-03-30T12:00:00.000Z');

  return {
    id: 'task-1',
    taskNumber: 12,
    creatorProfileId: 'profile-1',
    title: 'Update artist bio',
    description: null,
    status: 'todo',
    priority: 'medium',
    assigneeKind: 'human',
    assigneeUserId: null,
    agentType: null,
    agentStatus: 'idle',
    agentInput: null,
    agentOutput: null,
    agentError: null,
    releaseId: null,
    releaseTitle: null,
    parentTaskId: null,
    category: null,
    dueAt: null,
    scheduledFor: null,
    startedAt: null,
    completedAt: null,
    position: 0,
    sourceTemplateId: null,
    metadata: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

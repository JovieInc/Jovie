import type { RichTextDocument } from '@/lib/rich-text/document';

export type TaskStatus =
  | 'backlog'
  | 'todo'
  | 'in_progress'
  | 'done'
  | 'cancelled';

export type TaskPriority = 'urgent' | 'high' | 'medium' | 'low' | 'none';

export type TaskAssigneeKind = 'human' | 'jovie' | 'agent' | 'contact';

export type CreatorAgentKind =
  | 'claude_code'
  | 'codex'
  | 'cursor'
  | 'chatgpt'
  | 'grok'
  | 'mcp'
  | 'webhook'
  | 'custom';

export type CreatorAgentStatus = 'connected' | 'paused' | 'disconnected';

export interface CreatorAgentSummary {
  readonly id: string;
  readonly name: string;
  readonly kind: CreatorAgentKind;
  readonly roleLabel: string | null;
  readonly webhookUrl: string | null;
  readonly tokenPrefix: string;
  readonly status: CreatorAgentStatus;
  readonly lastSeenAt: Date | null;
}

export interface TaskTeamMember {
  readonly userId: string;
  readonly name: string;
  readonly email: string | null;
  readonly role: string;
  readonly isSelf: boolean;
}

export interface TaskCollaborator {
  readonly id: string;
  readonly name: string;
  readonly roleLabel: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly companyName: string | null;
}

export interface TaskAssigneeDirectory {
  readonly me: TaskTeamMember | null;
  readonly agents: readonly CreatorAgentSummary[];
  readonly team: readonly TaskTeamMember[];
  readonly contacts: readonly TaskCollaborator[];
}

export interface TaskAssigneeSelection {
  readonly assigneeKind: TaskAssigneeKind;
  readonly assigneeUserId?: string | null;
  readonly assigneeAgentId?: string | null;
  readonly assigneeContactPersonId?: string | null;
  readonly label?: string | null;
  readonly roleLabel?: string | null;
}

export type TaskAgentStatus =
  | 'idle'
  | 'queued'
  | 'drafting'
  | 'awaiting_review'
  | 'approved'
  | 'failed';

export interface TaskCursor {
  readonly position: number;
  readonly id: string;
}

export interface TaskFilters {
  readonly search?: string;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly assigneeKind?: TaskAssigneeKind;
  readonly releaseId?: string | null;
  readonly limit?: number;
  readonly cursor?: TaskCursor | null;
}

export interface TaskView {
  readonly id: string;
  readonly taskNumber: number;
  readonly creatorProfileId: string;
  readonly title: string;
  readonly description: string | null;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly assigneeKind: TaskAssigneeKind;
  readonly assigneeUserId: string | null;
  readonly assigneeAgentId?: string | null;
  readonly assigneeContactPersonId?: string | null;
  readonly assigneeName?: string | null;
  readonly assigneeRole?: string | null;
  readonly assigneeEmail?: string | null;
  readonly assigneeAgentKind?: CreatorAgentKind | null;
  readonly assigneeAgentConnectionStatus?: CreatorAgentStatus | null;
  readonly agentType: string | null;
  readonly agentStatus: TaskAgentStatus;
  readonly agentInput: Record<string, unknown> | null;
  readonly agentOutput: Record<string, unknown> | null;
  readonly agentError: string | null;
  readonly releaseId: string | null;
  readonly releaseTitle: string | null;
  readonly parentTaskId: string | null;
  readonly category: string | null;
  readonly dueAt: Date | null;
  readonly scheduledFor: Date | null;
  readonly startedAt: Date | null;
  readonly completedAt: Date | null;
  readonly position: number;
  readonly sourceTemplateId: string | null;
  readonly metadata: Record<string, unknown> | null;
  readonly mutationVersion?: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface TaskListResult {
  readonly tasks: TaskView[];
  readonly nextCursor: TaskCursor | null;
}

export interface TaskBoardColumnResult {
  readonly status: TaskStatus;
  readonly tasks: TaskView[];
  readonly totalCount: number;
  readonly nextCursor: TaskCursor | null;
}

export interface TaskBoardResult {
  readonly columns: TaskBoardColumnResult[];
  readonly totalCount: number;
}

export interface MoveTaskInput {
  readonly taskId: string;
  readonly expectedMutationVersion?: number;
  readonly toStatus: TaskStatus;
  readonly beforeTaskId?: string | null;
  readonly afterTaskId?: string | null;
}

/** A revision may only certify the complete task content returned with it. */
export type TaskMutationSnapshot = TaskView & {
  readonly mutationVersion: number;
};

export interface MoveTaskResult {
  readonly success: true;
  readonly affectedTasks: readonly TaskMutationSnapshot[];
}

export interface BulkTaskUpdateResult {
  readonly success: true;
  readonly affectedTasks: readonly TaskMutationSnapshot[];
}

export interface TaskStats {
  readonly backlog: number;
  readonly todo: number;
  readonly inProgress: number;
  readonly done: number;
  readonly cancelled: number;
  readonly activeTodoCount: number;
  readonly newActiveTodoCount: number;
}

export interface CreateTaskInput {
  readonly title: string;
  readonly description?: string | null;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly assigneeKind?: TaskAssigneeKind;
  readonly assigneeUserId?: string | null;
  readonly assigneeAgentId?: string | null;
  readonly assigneeContactPersonId?: string | null;
  readonly agentType?: string | null;
  readonly agentStatus?: TaskAgentStatus;
  readonly agentInput?: Record<string, unknown> | null;
  readonly agentOutput?: Record<string, unknown> | null;
  readonly agentError?: string | null;
  readonly releaseId?: string | null;
  readonly parentTaskId?: string | null;
  readonly category?: string | null;
  readonly dueAt?: Date | null;
  readonly scheduledFor?: Date | null;
  readonly startedAt?: Date | null;
  readonly completedAt?: Date | null;
  readonly sourceTemplateId?: string | null;
  readonly metadata?: Record<string, unknown> | null;
}

export interface UpdateTaskInput {
  readonly expectedMutationVersion?: number;
  readonly title?: string;
  readonly description?: string | null;
  readonly descriptionContent?: RichTextDocument;
  readonly status?: TaskStatus;
  readonly priority?: TaskPriority;
  readonly assigneeKind?: TaskAssigneeKind;
  readonly assigneeUserId?: string | null;
  readonly assigneeAgentId?: string | null;
  readonly assigneeContactPersonId?: string | null;
  readonly agentType?: string | null;
  readonly agentStatus?: TaskAgentStatus;
  readonly agentInput?: Record<string, unknown> | null;
  readonly agentOutput?: Record<string, unknown> | null;
  readonly agentError?: string | null;
  readonly releaseId?: string | null;
  readonly parentTaskId?: string | null;
  readonly category?: string | null;
  readonly dueAt?: Date | null;
  readonly scheduledFor?: Date | null;
  readonly startedAt?: Date | null;
  readonly completedAt?: Date | null;
  readonly position?: number;
  readonly sourceTemplateId?: string | null;
  readonly metadata?: Record<string, unknown> | null;
}

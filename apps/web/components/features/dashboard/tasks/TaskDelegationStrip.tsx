'use client';

import { Button } from '@jovie/ui';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Mail,
  Play,
  RotateCcw,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { toast } from '@/components/feedback';
import {
  buildCollaboratorMailtoHref,
  buildTaskHandoffBrief,
  formatCreatorAgentKind,
} from '@/lib/tasks/flow-routing';
import type { TaskView } from '@/lib/tasks/types';
import { cn } from '@/lib/utils';

const AGENT_STATUS_COPY: Record<TaskView['agentStatus'], string> = {
  idle: 'Ready',
  queued: 'Queued',
  drafting: 'Working',
  awaiting_review: 'Awaiting Review',
  approved: 'Approved',
  failed: 'Needs Attention',
};

function readSafeSummary(
  output: Record<string, unknown> | null
): string | null {
  const value = output?.summary;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readSafeDeliverableUrl(
  output: Record<string, unknown> | null
): string | null {
  const value = output?.deliverableUrl;
  if (typeof value !== 'string') return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export interface TaskDelegationStripProps {
  readonly task: TaskView;
  readonly resolvedRoleLabel?: string | null;
  readonly resolvedEmail?: string | null;
  readonly reviewPending?: boolean;
  readonly onRunWithJovie: (task: TaskView) => void;
  readonly onApproveAgentWork: (task: TaskView) => void;
  readonly onRequestAgentChanges: (task: TaskView) => void;
  readonly onTakeOver: (task: TaskView) => void;
}

export function TaskDelegationStrip({
  task,
  resolvedRoleLabel,
  resolvedEmail,
  reviewPending = false,
  onRunWithJovie,
  onApproveAgentWork,
  onRequestAgentChanges,
  onTakeOver,
}: Readonly<TaskDelegationStripProps>) {
  if (task.assigneeKind === 'human') return null;

  const summary = readSafeSummary(task.agentOutput);
  const deliverableUrl = readSafeDeliverableUrl(task.agentOutput);
  const email = resolvedEmail ?? task.assigneeEmail ?? null;

  if (task.assigneeKind === 'contact') {
    const label = task.assigneeName?.trim() || 'Collaborator';
    const role = resolvedRoleLabel ?? task.assigneeRole ?? 'Collaborator';
    return (
      <div
        data-testid='task-delegation-strip'
        className='flex flex-wrap items-center justify-between gap-2 border-b border-subtle pb-2.5 text-xs'
      >
        <div className='flex min-w-0 items-center gap-2 text-secondary-token'>
          <UserCheck className='h-3.5 w-3.5 shrink-0 text-accent-orange' />
          <span className='truncate font-medium text-primary-token'>
            {label}
          </span>
          <span className='truncate text-3xs text-tertiary-token'>{role}</span>
        </div>
        <div className='flex items-center gap-1.5'>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => {
              const brief = buildTaskHandoffBrief(task);
              void navigator.clipboard
                ?.writeText(brief)
                .then(() => toast.success('Brief copied for handoff'));
            }}
          >
            <Copy className='h-3 w-3' />
            Copy Brief
          </Button>
          {email ? (
            <Button type='button' variant='secondary' size='sm' asChild>
              <a href={buildCollaboratorMailtoHref(task, email)}>
                <Mail className='h-3 w-3' />
                Email
              </a>
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const isJovie = task.assigneeKind === 'jovie';
  const agentName = isJovie
    ? 'Jovie'
    : task.assigneeName?.trim() || 'Connected Agent';
  const agentSubtitle = isJovie
    ? 'Built-in agent'
    : (resolvedRoleLabel ??
      task.assigneeRole ??
      formatCreatorAgentKind(task.assigneeAgentKind));
  const statusLabel = AGENT_STATUS_COPY[task.agentStatus];
  const needsReview = task.agentStatus === 'awaiting_review';

  return (
    <div
      data-testid='task-delegation-strip'
      className='space-y-2 border-b border-subtle pb-2.5 text-xs'
    >
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-2'>
          {isJovie ? (
            <Sparkles className='h-3.5 w-3.5 shrink-0 text-accent-blue' />
          ) : (
            <Bot className='h-3.5 w-3.5 shrink-0 text-accent-teal' />
          )}
          <span className='truncate font-medium text-primary-token'>
            {agentName}
          </span>
          <span className='truncate text-3xs text-tertiary-token'>
            {agentSubtitle}
          </span>
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-3xs font-medium',
              needsReview
                ? 'bg-accent-orange-subtle text-accent-orange'
                : task.agentStatus === 'failed'
                  ? 'bg-accent-red-subtle text-accent-red'
                  : 'bg-surface-2 text-secondary-token'
            )}
          >
            {statusLabel}
          </span>
        </div>
        <div className='flex items-center gap-1.5'>
          {isJovie && task.status !== 'done' ? (
            <Button
              type='button'
              size='sm'
              onClick={() => onRunWithJovie(task)}
            >
              <Play className='h-3 w-3' />
              Run With Jovie
            </Button>
          ) : null}
          {needsReview ? (
            <>
              <Button
                type='button'
                size='sm'
                disabled={reviewPending}
                onClick={() => onApproveAgentWork(task)}
              >
                <Check className='h-3 w-3' />
                Approve & Complete
              </Button>
              <Button
                type='button'
                variant='secondary'
                size='sm'
                disabled={reviewPending}
                onClick={() => onRequestAgentChanges(task)}
              >
                <RotateCcw className='h-3 w-3' />
                Request Changes
              </Button>
            </>
          ) : null}
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => onTakeOver(task)}
          >
            Take Over
          </Button>
        </div>
      </div>

      {summary ? (
        <p className='text-xs leading-relaxed text-secondary-token'>
          {summary}
        </p>
      ) : null}

      {deliverableUrl ? (
        <a
          href={deliverableUrl}
          target='_blank'
          rel='noopener noreferrer'
          className='inline-flex items-center gap-1 text-3xs font-medium text-accent-blue hover:underline'
        >
          Open Deliverable
          <ExternalLink className='h-3 w-3' />
        </a>
      ) : null}

      {task.agentError ? (
        <p className='text-3xs text-accent-red'>{task.agentError}</p>
      ) : null}
    </div>
  );
}

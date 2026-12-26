'use client';

import { PlainButton } from '@jovie/ui';
import React from 'react';
import { ShellListRowFrame } from '@/components/organisms/table/atoms/ShellListRowFrame';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';
import { cn } from '@/lib/utils';
import { ReleaseTaskDueBadge } from './ReleaseTaskDueBadge';
import { ReleaseTaskMenu } from './ReleaseTaskMenu';
import {
  isReleaseTaskAutomated,
  isReleaseTaskDone,
  ReleaseTaskAutoBadge,
  ReleaseTaskCheckbox,
  ReleaseTaskTitleText,
} from './ReleaseTaskRowPrimitives';

interface ReleaseTaskCompactRowProps {
  readonly releaseDate?: Date | string | null;
  readonly task: ReleaseTaskView;
  readonly onToggle: (taskId: string, done: boolean) => void;
  readonly onNavigate: (taskId: string) => void;
}

/**
 * ReleaseTaskCompactRow — compact list row renderer for release tasks.
 * High-churn over real production ReleaseTaskView data (status toggles, due dates, AI badges).
 *
 * Memoized + canonical focus rings + DS subtle motion only (shell handoff rot 20).
 */
export const ReleaseTaskCompactRow = React.memo(function ReleaseTaskCompactRow({
  task,
  releaseDate,
  onToggle,
  onNavigate,
}: ReleaseTaskCompactRowProps) {
  const isDone = isReleaseTaskDone(task);
  const isAi = isReleaseTaskAutomated(task);

  return (
    <ReleaseTaskMenu task={task} releaseDate={releaseDate}>
      <ShellListRowFrame
        tabIndex={-1}
        density='compact'
        className='flex items-center gap-2 px-3'
      >
        <ReleaseTaskCheckbox task={task} isDone={isDone} onToggle={onToggle} />
        <PlainButton
          type='button'
          onClick={() => onNavigate(task.id)}
          className={cn(
            'flex-1 truncate text-left text-2xs outline-none focus-visible:ring-2 focus-visible:ring-ring/55 focus-visible:ring-offset-2 focus-visible:ring-offset-base',
            isAi && 'opacity-70'
          )}
        >
          <ReleaseTaskTitleText className='block' isDone={isDone}>
            {task.title}
            {isAi && (
              <ReleaseTaskAutoBadge className='ml-1 text-accent-purple'>
                AI
              </ReleaseTaskAutoBadge>
            )}
          </ReleaseTaskTitleText>
        </PlainButton>
        <ReleaseTaskDueBadge
          dueDate={task.dueDate}
          dueDaysOffset={task.dueDaysOffset}
          isCompleted={isDone}
        />
      </ShellListRowFrame>
    </ReleaseTaskMenu>
  );
});

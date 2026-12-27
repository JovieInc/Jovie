'use client';
import { ConfirmDialog } from '@jovie/ui';
import { QueryClientContext } from '@tanstack/react-query';
import { type ReactElement, useContext, useState } from 'react';
import { toast } from '@/components/feedback';
import { TableContextMenu } from '@/components/organisms/table';
import {
  useDeleteTaskMutation,
  useUpdateTaskMutation,
} from '@/lib/queries/useReleaseTaskMutations';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';
import { TaskDateDialog } from '../tasks/TaskDateDialog';
import { buildTaskActionMenuItems } from '../tasks/task-action-registry';

type ReleaseTaskMenuProps = Readonly<{
  task: Pick<
    ReleaseTaskView,
    'id' | 'releaseId' | 'status' | 'priority' | 'assigneeType' | 'dueDate'
  >;
  releaseDate?: Date | string | null;
  children: ReactElement;
}>;

export function ReleaseTaskMenu(props: ReleaseTaskMenuProps) {
  // Public showcase rows have no query client or writable task.
  return useContext(QueryClientContext) ? (
    <EditableReleaseTaskMenu {...props} />
  ) : (
    props.children
  );
}

function EditableReleaseTaskMenu({
  task,
  releaseDate,
  children,
}: ReleaseTaskMenuProps) {
  const [dialog, setDialog] = useState<'date' | 'delete' | null>(null);
  const update = useUpdateTaskMutation(task.releaseId);
  const remove = useDeleteTaskMutation(task.releaseId);
  function save(data: Parameters<typeof update.mutate>[0]['data']) {
    update.mutate(
      { taskId: task.id, data },
      { onError: () => toast.error("Couldn't update task") }
    );
  }
  const items = buildTaskActionMenuItems({
    task: {
      ...task,
      assigneeKind: task.assigneeType === 'human' ? 'human' : 'jovie',
      dueAt: task.dueDate,
      releaseDate: releaseDate ? new Date(releaseDate) : null,
    },
    handlers: {
      onUpdateStatus: (_, status) => save({ status }),
      onUpdatePriority: (_, priority) => save({ priority }),
      onUpdateAssignee: (_, kind) =>
        save({ assigneeType: kind === 'human' ? 'human' : 'ai_workflow' }),
      onUpdateDue: (_, dueDate) => save({ dueDate }),
      onPickDate: () => setDialog('date'),
      onRequestDelete: () => setDialog('delete'),
    },
  });
  return (
    <>
      <TableContextMenu items={items}>{children}</TableContextMenu>
      {dialog === 'date' && (
        <TaskDateDialog
          dueAt={task.dueDate}
          onClose={() => setDialog(null)}
          onSave={dueDate => save({ dueDate })}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          open
          onOpenChange={open => {
            if (!open) setDialog(null);
          }}
          title='Delete task?'
          description="This task can't be recovered."
          confirmLabel='Delete'
          variant='destructive'
          onConfirm={async () => {
            await remove.mutateAsync(task.id);
          }}
        />
      )}
    </>
  );
}

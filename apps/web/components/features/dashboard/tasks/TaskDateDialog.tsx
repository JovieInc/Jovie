'use client';
import { ConfirmDialog, Input } from '@jovie/ui';
import { format, parseISO } from 'date-fns';
import { useState } from 'react';
import { TASK_DATE_TITLE } from './task-action-registry';

export function TaskDateDialog({
  dueAt,
  onClose,
  onSave,
}: Readonly<{
  dueAt: Date | null;
  onClose: () => void;
  onSave: (date: Date) => void;
}>) {
  const [date, setDate] = useState(() =>
    dueAt ? format(new Date(dueAt), 'yyyy-MM-dd') : ''
  );
  return (
    <ConfirmDialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
      title={TASK_DATE_TITLE}
      confirmLabel='Save'
      confirmDisabled={!date}
      onConfirm={() => onSave(parseISO(date))}
    >
      <Input
        aria-label='Due Date'
        type='date'
        value={date}
        onChange={event => setDate(event.target.value)}
      />
    </ConfirmDialog>
  );
}

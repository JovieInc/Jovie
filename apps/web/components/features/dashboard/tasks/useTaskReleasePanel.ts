'use client';

import { useCallback, useEffect, useState } from 'react';

interface TaskReleasePanelTarget {
  readonly releaseId: string;
  readonly taskId: string;
}

/**
 * The Tasks release panel belongs to one chosen row (JOV-17993): it opens
 * for a task's release and closes as soon as that task is no longer the
 * chosen row, including when nothing is chosen.
 */
export function useTaskReleasePanel(selectedTaskId: string | null) {
  const [target, setTarget] = useState<TaskReleasePanelTarget | null>(null);
  const isCurrent = target !== null && target.taskId === selectedTaskId;

  useEffect(() => {
    if (target && !isCurrent) setTarget(null);
  }, [isCurrent, target]);

  const openReleasePanel = useCallback(
    (taskId: string, releaseId: string) => setTarget({ taskId, releaseId }),
    []
  );
  const closeReleasePanel = useCallback(() => setTarget(null), []);

  return {
    selectedReleaseId: isCurrent ? target.releaseId : null,
    openReleasePanel,
    closeReleasePanel,
  };
}

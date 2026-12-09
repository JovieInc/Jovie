import { describe, expect, it } from 'vitest';
import type { TaskView } from '@/lib/tasks/types';
import {
  getReleasePanelStatus,
  getTaskAssigneeVisual,
  getTaskCategoryLabel,
  getTaskChildProgress,
  getTaskPriorityVisual,
  getTaskStageVisual,
  getTaskStatusVisual,
  isTaskAgentWorking,
  resolveTaskStatusGlyphState,
} from './task-presentation';

describe('task-presentation', () => {
  it('maps in-progress review states to the half-ring review stage', () => {
    expect(getTaskStageVisual('in_progress', 'awaiting_review')).toMatchObject({
      label: 'In Review',
      percent: 50,
      accent: 'green',
      isTerminal: false,
    });

    expect(getTaskStageVisual('in_progress', 'approved')).toMatchObject({
      label: 'In Review',
      percent: 50,
      accent: 'green',
      isTerminal: false,
    });
  });

  it('maps active draft work to the quarter-ring progress stage', () => {
    expect(getTaskStageVisual('in_progress', 'drafting')).toMatchObject({
      label: 'In Progress',
      percent: 25,
      accent: 'orange',
      isTerminal: false,
    });
  });

  it('maps terminal states and priorities deterministically', () => {
    expect(getTaskStageVisual('done', 'approved')).toMatchObject({
      label: 'Done',
      percent: 100,
      accent: 'green',
      isTerminal: true,
    });

    expect(getTaskStageVisual('todo', 'idle')).toMatchObject({
      label: 'Not Started',
      percent: 0,
      accent: 'gray',
      isTerminal: false,
    });

    expect(getTaskStageVisual('cancelled', 'failed')).toMatchObject({
      label: 'Cancelled',
      percent: 0,
      accent: 'gray',
      isTerminal: true,
    });

    expect(getTaskStatusVisual('done')).toMatchObject({
      label: 'Done',
      accent: 'green',
      filled: true,
    });

    expect(getTaskPriorityVisual('none')).toMatchObject({
      label: 'None',
      accent: 'gray',
    });

    expect(getTaskPriorityVisual('high')).toMatchObject({
      label: 'High',
      accent: 'orange',
    });

    expect(getTaskAssigneeVisual('human', 'Tim White')).toMatchObject({
      label: 'Me',
      avatarName: 'Me',
      accent: 'blue',
    });

    // Release/song titles must never surface as the assignee chip (GH-12331).
    expect(getTaskAssigneeVisual('human', 'Take Me Over')).toMatchObject({
      label: 'Me',
      avatarName: 'Me',
    });
    expect(
      getTaskAssigneeVisual('jovie', "Love Don't Let Me Down")
    ).toMatchObject({
      label: 'Jovie',
      avatarName: 'Jovie',
    });
  });

  it('Title-Cases category labels and degrades on blank input', () => {
    expect(getTaskCategoryLabel('distribution')).toBe('Distribution');
    expect(getTaskCategoryLabel('  design ')).toBe('Design');
    expect(getTaskCategoryLabel('')).toBeNull();
    expect(getTaskCategoryLabel('   ')).toBeNull();
    expect(getTaskCategoryLabel(null)).toBeNull();
    expect(getTaskCategoryLabel(undefined)).toBeNull();
  });

  it('flags the agent-working glyph only for live Jovie in-progress work', () => {
    expect(isTaskAgentWorking('jovie', 'in_progress', 'drafting')).toBe(true);
    expect(isTaskAgentWorking('jovie', 'in_progress', 'queued')).toBe(true);
    expect(isTaskAgentWorking('jovie', 'in_progress', 'awaiting_review')).toBe(
      true
    );
    // Terminal / idle agent states are not "in-flight".
    expect(isTaskAgentWorking('jovie', 'in_progress', 'idle')).toBe(false);
    expect(isTaskAgentWorking('jovie', 'in_progress', 'approved')).toBe(false);
    expect(isTaskAgentWorking('jovie', 'in_progress', 'failed')).toBe(false);
    // Human-owned or non-active statuses never show the glyph.
    expect(isTaskAgentWorking('human', 'in_progress', 'drafting')).toBe(false);
    expect(isTaskAgentWorking('jovie', 'todo', 'drafting')).toBe(false);
    expect(isTaskAgentWorking('jovie', 'done', 'approved')).toBe(false);
  });

  it('maps task rows to canonical StatusGlyph states', () => {
    expect(resolveTaskStatusGlyphState('todo')).toBe('todo');
    expect(resolveTaskStatusGlyphState('in_progress', 'drafting')).toBe(
      'in_progress'
    );
    expect(resolveTaskStatusGlyphState('in_progress', 'awaiting_review')).toBe(
      'in_review'
    );
    expect(resolveTaskStatusGlyphState('done')).toBe('success');
    expect(resolveTaskStatusGlyphState('cancelled')).toBe('cancelled');
  });

  it('reads parent rollup progress from task metadata', () => {
    const task = { metadata: null } as TaskView;
    expect(
      getTaskChildProgress({
        ...task,
        metadata: { childProgress: { completed: 14, total: 33 } },
      })
    ).toEqual({ completed: 14, total: 33 });
    expect(
      getTaskChildProgress({
        ...task,
        metadata: { childProgress: { completed: 2, total: 0 } },
      })
    ).toBeNull();
  });

  it('prefers the error state, then loading, for the release rail', () => {
    expect(getReleasePanelStatus({ isError: true, isLoading: true })).toBe(
      'error'
    );
    expect(getReleasePanelStatus({ isError: false, isLoading: true })).toBe(
      'loading'
    );
    expect(getReleasePanelStatus({ isError: false, isLoading: false })).toBe(
      'empty'
    );
  });
});

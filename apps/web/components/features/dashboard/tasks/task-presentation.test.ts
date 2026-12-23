import { describe, expect, it } from 'vitest';
import {
  getReleasePanelStatus,
  getTaskAssigneeVisual,
  getTaskCategoryLabel,
  getTaskContextLabel,
  getTaskPriorityVisual,
  getTaskStageVisual,
  getTaskStatusVisual,
  getTaskWhenLabel,
  isTaskAgentWorking,
  isTaskClosed,
} from './task-presentation';

describe('task-presentation', () => {
  it('maps in-progress review states to the 75 percent stage', () => {
    expect(getTaskStageVisual('in_progress', 'awaiting_review')).toMatchObject({
      label: 'In Progress',
      percent: 75,
      accent: 'orange',
      isTerminal: false,
    });

    expect(getTaskStageVisual('in_progress', 'approved')).toMatchObject({
      label: 'In Progress',
      percent: 75,
      accent: 'orange',
      isTerminal: false,
    });
  });

  it('maps active draft work to the 50 percent stage', () => {
    expect(getTaskStageVisual('in_progress', 'drafting')).toMatchObject({
      label: 'In Progress',
      percent: 50,
      accent: 'blue',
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
      percent: 25,
      accent: 'blue',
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

describe('task line labels', () => {
  const now = new Date(2026, 11, 23, 12);

  it('writes due dates as words for the coming week', () => {
    expect(getTaskWhenLabel(new Date(2026, 11, 23, 8), now)).toBe('Today');
    expect(getTaskWhenLabel(new Date(2026, 11, 24), now)).toBe('Tomorrow');
    expect(getTaskWhenLabel(new Date(2026, 11, 22), now)).toBe('Yesterday');
    expect(getTaskWhenLabel(new Date(2026, 11, 25), now)).toBe('Friday');
    expect(getTaskWhenLabel(new Date(2027, 0, 16), now)).toBe('Jan 16, 2027');
    expect(getTaskWhenLabel(new Date(2026, 11, 2), now)).toBe('Dec 2');
    expect(getTaskWhenLabel(null, now)).toBeNull();
  });

  it('drops due dates too far past to act on', () => {
    expect(getTaskWhenLabel(new Date(2025, 0, 1), now)).toBeNull();
  });

  it('describes open Jovie work, then falls back to what a task belongs to', () => {
    const base = {
      assigneeKind: 'jovie',
      status: 'in_progress',
      agentStatus: 'awaiting_review',
      releaseTitle: 'First Frost',
      category: 'press',
    } as const;

    expect(getTaskContextLabel(base)).toBe('Waiting for you');
    expect(getTaskContextLabel({ ...base, agentStatus: 'idle' })).toBe(
      'First Frost'
    );
    expect(getTaskContextLabel({ ...base, status: 'done' })).toBe(
      'First Frost'
    );
    expect(
      getTaskContextLabel({
        ...base,
        assigneeKind: 'human',
        releaseTitle: null,
      })
    ).toBe('Press');
  });

  it('treats done and cancelled tasks as closed', () => {
    expect(isTaskClosed({ status: 'done' })).toBe(true);
    expect(isTaskClosed({ status: 'cancelled' })).toBe(true);
    expect(isTaskClosed({ status: 'todo' })).toBe(false);
  });
});

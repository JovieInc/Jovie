import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  TaskDocumentNavigation,
  TaskWorkspaceHeaderBar,
} from './TaskWorkspaceHeaderBar';

describe('TaskWorkspaceHeaderBar', () => {
  it('uses the single unified header-height token (founder lock 2026-09-25)', () => {
    const source = readFileSync(
      resolve(__dirname, './TaskWorkspaceHeaderBar.tsx'),
      'utf8'
    );

    expect(source).toContain(
      'h-(--app-shell-header-height) min-h-(--app-shell-header-height)'
    );
    expect(source).not.toContain('--app-shell-header-height-compact');
  });

  it('keeps the primary New Task action visible at every breakpoint', () => {
    const source = readFileSync(
      resolve(__dirname, './TaskWorkspaceHeaderBar.tsx'),
      'utf8'
    );

    expect(source).toMatch(
      /PageToolbarActionButton[\s\S]*?'New Task'|label='New Task'/
    );
    expect(source).not.toContain("'hidden lg:inline-flex'");
  });
});

describe('TaskWorkspaceHeaderBar focus', () => {
  it('moves focus to the draft field on entering create mode, not with autoFocus', () => {
    const source = readFileSync(
      resolve(__dirname, './TaskWorkspaceHeaderBar.tsx'),
      'utf8'
    );

    expect(source).not.toMatch(/\bautoFocus\b/);
    expect(source).toContain(
      "if (mode === 'create') draftInputRef.current?.focus();"
    );
  });
});

describe('TaskWorkspaceHeaderBar control heights (JOV-12567)', () => {
  it('sits on the 28px control and 44px bar contract', () => {
    const source = readFileSync(
      resolve(__dirname, './TaskWorkspaceHeaderBar.tsx'),
      'utf8'
    );

    expect(source).not.toContain('AppSegmentControl');
    expect(source).toContain("'h-7 px-2.5'");
    expect(source).toContain("'h-7 w-7 px-0'");
    expect(source).toContain("'h-7 max-w-lg min-w-0'");
    expect(source).not.toContain("'h-8 px-2.5'");
    expect(source).not.toContain("'h-8 w-8 px-0'");
    expect(source).not.toContain('sm:before:h-8');
  });
});

describe('TaskWorkspaceHeaderBar start slot (JOV-17886, JOV-17988)', () => {
  const tabScroller = (mode: 'default' | 'create') => {
    render(
      <TooltipProvider>
        <TaskWorkspaceHeaderBar
          mode={mode}
          draftTitle=''
          taskCount={12}
          onDraftTitleChange={vi.fn()}
          onCancelCreate={vi.fn()}
          onSubmitCreate={vi.fn()}
          createPending={false}
          filterCategories={[]}
          onClearFilters={vi.fn()}
          onCreateTask={vi.fn()}
          viewMode='board'
          onViewModeChange={vi.fn()}
          showCancelledColumn={false}
          onShowCancelledColumnChange={vi.fn()}
        />
      </TooltipProvider>
    );
    return screen.getByTestId('tasks-workspace-subheader').firstElementChild
      ?.firstElementChild;
  };

  it('shows the open count instead of assignee tabs', () => {
    const scroller = tabScroller('default');

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(scroller).toContainElement(screen.getByText('12 Open Tasks'));
    expect(scroller).toHaveClass('overflow-y-hidden');
    expect(scroller).not.toHaveClass('overflow-visible');
  });

  it('leaves the draft field unclipped in create mode', () => {
    const scroller = tabScroller('create');

    expect(scroller).toContainElement(screen.getByLabelText('New Task Name'));
    expect(scroller).toHaveClass('overflow-visible');
  });
});

it('reports the open count in the document navigation', () => {
  render(
    <TooltipProvider>
      <TaskDocumentNavigation
        taskCount={8}
        filterCategories={[]}
        onClearFilters={vi.fn()}
      />
    </TooltipProvider>
  );
  expect(screen.getByText('8 open')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Next Task' })).toBeDisabled();
});

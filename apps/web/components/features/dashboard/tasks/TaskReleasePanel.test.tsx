import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SIDEBAR_WIDTH } from '@/lib/constants/layout';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TaskReleasePanel, TaskReleasePanelStatus } from './TaskReleasePanel';

vi.mock('@/components/organisms/release-sidebar', () => ({
  ReleaseSidebar: ({ release }: { release: { title: string } }) => (
    <p>{release.title}</p>
  ),
}));

type PanelProps = ComponentProps<typeof TaskReleasePanel>;

describe('TaskReleasePanel', () => {
  it('shows the closable loading panel until the release code arrives', async () => {
    const onClose = vi.fn();
    const props = {
      release: { title: 'Walked Away' },
      onClose,
    } as unknown as PanelProps;
    render(<TaskReleasePanel {...props} />);

    expect(screen.getByTestId('task-release-panel-loading')).toHaveTextContent(
      'Loading release'
    );
    expect(await screen.findByText('Walked Away')).toBeInTheDocument();
    expect(screen.queryByTestId('task-release-panel-loading')).toBeNull();
  });
});

describe('TaskReleasePanelStatus', () => {
  it.each([
    ['loading', 'Loading release'],
    ['error', "Couldn't load this release"],
    ['empty', 'Release not found'],
  ] as const)('explains the %s state', async (status, title) => {
    const { container } = render(
      <TaskReleasePanelStatus status={status} onClose={vi.fn()} />
    );

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('opens at the width every side panel shares', () => {
    expect(SIDEBAR_WIDTH).toBe(360);
    render(<TaskReleasePanelStatus status='loading' onClose={vi.fn()} />);

    expect(screen.getByTestId('task-release-panel-status')).toHaveStyle({
      width: `${SIDEBAR_WIDTH}px`,
    });
  });

  it('retries a failed load', () => {
    const onRetry = vi.fn();
    render(
      <TaskReleasePanelStatus
        status='error'
        onClose={vi.fn()}
        onRetry={onRetry}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

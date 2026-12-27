import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TOOL_STATE_PARTS } from './fixtures/tool-states';
import { TOOL_STATUS_PARTS } from './fixtures/tool-status';
import { ToolPartsRenderer } from './tool-ui';

const upgrade = vi.hoisted(() => vi.fn());

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { readonly children?: ReactNode }) => (
    <button type='button' onClick={upgrade}>
      {children}
    </button>
  ),
}));

describe('ToolPartsRenderer states', () => {
  it('shows a running status row while the stream is open', async () => {
    const { container } = render(
      <ToolPartsRenderer
        variant='chat'
        isStreaming
        parts={TOOL_STATE_PARTS.loading}
      />
    );

    expect(screen.getByRole('status')).toHaveAttribute(
      'data-operation-status',
      'working'
    );
    await expectNoA11yViolations(container);
  });

  it('renders nothing when the reply has no tool parts', () => {
    const { container } = render(
      <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.empty} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('announces a failed step politely and opens its explanation', async () => {
    const { container } = render(
      <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.error} />
    );

    const alert = screen.getByRole('status');
    expect(alert).toHaveAttribute('data-tool-state', 'failed');
    expect(alert).toHaveTextContent("Couldn't inspect that source");
    expect(alert).not.toHaveTextContent('Press source could not be loaded.');
    await expectNoA11yViolations(container);
  });

  it('keeps a saved and a failed call in one timeline', async () => {
    const { container } = render(
      <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.partial} />
    );

    const feed = screen.getByTestId('tool-activity-feed');
    expect(feed).toHaveAttribute('data-tool-count', '2');
    expect(within(feed).getByRole('status')).toHaveAttribute(
      'data-operation-status',
      'failed'
    );
    expect(within(feed).getByRole('button', { expanded: true })).toBeVisible();
    const [saved, failed] = within(feed).getAllByTestId('tool-status-row');
    expect(saved).toHaveAttribute('data-operation-status', 'succeeded');
    expect(failed).toHaveTextContent("Couldn't inspect that source");
    expect(failed).not.toHaveTextContent(
      'Second press source could not be loaded.'
    );
    await expectNoA11yViolations(container);
  });

  it('shows one failure and one Try Again after a failed retry', () => {
    const [failed] = TOOL_STATE_PARTS.error;
    render(
      <ToolPartsRenderer
        variant='chat'
        parts={[failed, { ...failed, toolCallId: 'press-source:again' }]}
      />
    );
    expect(screen.getAllByTestId('tool-status-row')).toHaveLength(1);
    expect(screen.queryByText('2 steps')).toBeNull();
  });

  it('excludes long model summaries from both status text and tooltips', async () => {
    const { container } = render(
      <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.longContent} />
    );

    await userEvent.click(screen.getByRole('button', { expanded: false }));
    const rows = screen.getAllByTestId('tool-status-row');
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(row).toHaveTextContent('Source inspected');
      expect(row.innerHTML).not.toContain('Midnight Drive');
    }
    await expectNoA11yViolations(container);
  });

  it('names an unreachable service with its retry next step', async () => {
    const { container } = render(
      <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.offline} />
    );

    const alert = screen.getByTestId('tool-status-row');
    expect(alert).toHaveTextContent(
      'The service behind this action is temporarily unavailable.'
    );
    expect(alert).toHaveTextContent(
      'Retry in a few minutes or ask Jovie for an alternate approach.'
    );
    await expectNoA11yViolations(container);
  });

  it('shows a plan-locked tool with one working upgrade prompt', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ToolPartsRenderer
        variant='chat'
        parts={TOOL_STATE_PARTS.permissionDenied}
      />
    );

    expect(screen.getByTestId('tool-status-row')).toHaveAttribute(
      'data-tool-locked',
      'true'
    );
    expect(screen.getByText('Album art is a Max feature')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Upgrade to Max' }));
    expect(upgrade).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });

  it('stays axe-clean for a right-to-left receipt', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.rtl} />
      </div>
    );

    expect(screen.getByRole('status')).toHaveTextContent('Source inspected');
    expect(screen.getByRole('status')).not.toHaveTextContent(
      'تم حفظ مصدر الصحافة.'
    );
    await expectNoA11yViolations(container);
  });
});

it('changes words only for a real event and keeps seconds outside polite updates', () => {
  vi.useFakeTimers();
  try {
    const view = (
      parts: typeof TOOL_STATE_PARTS.loading,
      isStreaming = true
    ) => (
      <ToolPartsRenderer
        variant='chat'
        parts={parts}
        isStreaming={isStreaming}
      />
    );
    const { rerender } = render(view(TOOL_STATE_PARTS.loading));
    const live = screen.getByRole('status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent(/^Inspecting that source$/);
    act(() => vi.advanceTimersByTime(8100));
    expect(screen.getByText('8s')).toBeVisible();
    expect(live).toHaveTextContent(/^Inspecting that source$/);
    rerender(
      <ToolPartsRenderer variant='chat' parts={TOOL_STATUS_PARTS.succeeded} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Source inspected');
    expect(screen.queryByText(/steps/)).toBeNull();
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByText('8s')).toBeVisible();
  } finally {
    vi.useRealTimers();
  }
});

it('opens old steps from the keyboard without fabricating elapsed time', async () => {
  const user = userEvent.setup();
  render(
    <ToolPartsRenderer variant='chat' parts={TOOL_STATE_PARTS.longContent} />
  );
  expect(screen.getByText('4 steps')).toBeVisible();
  expect(screen.queryByText(/\d+s$/)).toBeNull();
  const toggle = screen.getByRole('button', { expanded: false });
  toggle.focus();
  await user.keyboard('{Enter}');
  expect(screen.getAllByTestId('tool-status-row')).toHaveLength(4);
  await user.keyboard(' ');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

it('retries only an explicitly retryable failure', async () => {
  const retry = vi.fn();
  const { rerender } = render(
    <ToolPartsRenderer
      variant='chat'
      parts={TOOL_STATE_PARTS.offline}
      onRetry={retry}
    />
  );
  await userEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  expect(retry).toHaveBeenCalledOnce();
  for (const parts of [
    TOOL_STATUS_PARTS.pending,
    TOOL_STATUS_PARTS.cancelled,
  ]) {
    rerender(
      <ToolPartsRenderer variant='chat' parts={parts} onRetry={retry} />
    );
    expect(screen.queryByText('Try Again')).toBeNull();
  }
});

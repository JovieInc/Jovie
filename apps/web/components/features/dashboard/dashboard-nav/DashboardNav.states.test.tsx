import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  mockUseChatConversationsQuery,
  mockUsePathname,
  renderDashboardNav,
  resetDashboardNavTestMocks,
} from '@/tests/utils/dashboard-nav-test-support';

vi.mock('@/components/shell/RuntimeUpdateProvider', () => ({
  useRuntimeUpdate: () => null,
}));

vi.mock('next/link', () => ({
  default: React.forwardRef<
    HTMLAnchorElement,
    React.ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
  >(function TestLink({ prefetch: _prefetch, ...props }, ref) {
    return <a {...props} ref={ref} />;
  }),
}));

type ConversationsResult = ReturnType<typeof mockUseChatConversationsQuery>;

function conversationsResult(result: Record<string, unknown>) {
  return { data: undefined, ...result } as unknown as ConversationsResult;
}

function chat(id: string, title: string) {
  const at = new Date().toISOString();
  return {
    id,
    title,
    createdAt: at,
    updatedAt: at,
    latestTurnStatus: 'completed' as const,
  };
}

function nav() {
  return screen.getByRole('navigation', { name: 'Dashboard Navigation' });
}

describe('DashboardNav states', () => {
  beforeEach(() => {
    resetDashboardNavTestMocks();
    mockUsePathname.mockReturnValue(APP_ROUTES.LIBRARY);
  });

  afterEach(() => {
    resetDashboardNavTestMocks();
  });

  it('shows a skeleton history row while recent chats load', async () => {
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({ isLoading: true })
    );
    const { container } = renderDashboardNav({
      penRail: true,
      headerOwnsInbox: true,
      renderFn: render,
    });

    expect(nav().querySelector('.skeleton')).toBeNull();
    fireEvent.keyDown(screen.getByRole('link', { name: 'Chat' }), {
      key: 'ArrowRight',
    });
    expect(document.querySelector('.skeleton')).not.toBeNull();
    expect(screen.queryByText('Conversations unavailable')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('renders navigation only when there is no chat history', async () => {
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({ data: [] })
    );
    const { container } = renderDashboardNav({
      penRail: true,
      headerOwnsInbox: true,
      renderFn: render,
    });

    fireEvent.keyDown(screen.getByRole('link', { name: 'Chat' }), {
      key: 'ArrowRight',
    });
    expect(screen.getByText('No chats yet')).toBeInTheDocument();
    expect(nav().querySelector('[data-sidebar-history-header]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'New Chat' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('reports unavailable history and retries on request', async () => {
    const refetch = vi.fn(() => Promise.resolve());
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({ isError: true, refetch })
    );
    const { container } = renderDashboardNav({
      penRail: true,
      headerOwnsInbox: true,
      renderFn: render,
    });

    fireEvent.keyDown(screen.getByRole('link', { name: 'Chat' }), {
      key: 'ArrowRight',
    });
    expect(screen.getByText('Conversations unavailable')).toBeInTheDocument();
    await expectNoA11yViolations(container);

    fireEvent.click(screen.getByRole('button', { name: 'Retry Chats' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps retry working when an offline refetch rejects', async () => {
    const refetch = vi.fn(() =>
      Promise.reject(new TypeError('Failed to fetch'))
    );
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({ isError: true, refetch })
    );
    const { container } = renderDashboardNav({
      penRail: true,
      headerOwnsInbox: true,
      renderFn: render,
    });

    fireEvent.keyDown(screen.getByRole('link', { name: 'Chat' }), {
      key: 'ArrowRight',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry Chats' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry Chats' }));
    expect(refetch).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Conversations unavailable')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders long chat titles in full for assistive tech', async () => {
    const title =
      'Plan the full European summer festival run including travel, merch restocks and every press interview request';
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({ data: [chat('long', title)] })
    );
    const { container } = renderDashboardNav({
      penRail: true,
      headerOwnsInbox: true,
      renderFn: render,
    });

    fireEvent.keyDown(screen.getByRole('link', { name: 'Chat' }), {
      key: 'ArrowRight',
    });
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    await expectNoA11yViolations(container);
  });

  it('renders right-to-left chat titles accessibly', async () => {
    const title = 'خطة جولة المهرجانات الصيفية في أوروبا';
    mockUseChatConversationsQuery.mockReturnValue(
      conversationsResult({ data: [chat('rtl', title)] })
    );
    const { container } = renderDashboardNav({
      penRail: true,
      headerOwnsInbox: true,
      renderFn: ui => render(<div dir='rtl'>{ui}</div>),
    });

    fireEvent.keyDown(screen.getByRole('link', { name: 'Chat' }), {
      key: 'ArrowRight',
    });
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    await expectNoA11yViolations(container);
  });
});

describe('Chat routes with contextual history', () => {
  afterEach(() => {
    resetDashboardNavTestMocks();
  });

  it.each([APP_ROUTES.CHAT, `${APP_ROUTES.CHAT}/existing-thread`])(
    'keeps direct Chat access without a second history disclosure at %s',
    path => {
      mockUsePathname.mockReturnValue(path);
      renderDashboardNav({
        renderFn: render,
        headerOwnsInbox: true,
        penRail: true,
      });
      const chatLink = screen.getByRole('link', { name: 'Chat' });
      expect(chatLink).not.toHaveAttribute('aria-expanded');
      expect(chatLink.getAttribute('aria-current')).toBe(
        path === APP_ROUTES.CHAT ? 'page' : null
      );
      expect(screen.queryByRole('dialog', { name: 'Recent Chats' })).toBeNull();
    }
  );

  it('omits the alternate rail history on Chat', () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.CHAT);
    renderDashboardNav({ renderFn: render, headerOwnsInbox: true });
    expect(screen.queryByRole('button', { name: 'Chat History' })).toBeNull();
  });
});

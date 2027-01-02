import { render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { expect, it, vi } from 'vitest';
import {
  ChatEntityPanelProvider,
  useChatEntityPanel,
} from '@/app/app/(shell)/chat/ChatEntityPanelContext';
import { ChatEntityRightPanelHost } from '@/app/app/(shell)/chat/ChatEntityRightPanelHost';

const { registerRightPanel } = vi.hoisted(() => ({
  registerRightPanel: vi.fn(),
}));

vi.mock('next/dynamic', () => ({
  default: () => () => null,
}));
vi.mock('@/app/app/(shell)/dashboard/PreviewPanelContext', () => ({
  usePreviewPanelState: () => ({
    isOpen: false,
    open: vi.fn(),
    close: vi.fn(),
  }),
}));
vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: registerRightPanel,
}));
vi.mock('@/lib/queries', async importOriginal => ({
  ...(await importOriginal<object>()),
  usePlanGate: () => ({ canAccessTasksWorkspace: false, isLoading: false }),
}));

const onTargets = vi.fn();

function OwnProfileContext() {
  const { contextTargets, upsertContext } = useChatEntityPanel();
  useEffect(() => {
    upsertContext({
      kind: 'profile',
      id: 'profile-1',
      label: 'Test Artist',
      source: 'tool',
      focusKey: 'tool-1:profile',
    });
  }, [upsertContext]);
  useEffect(() => onTargets(contextTargets.length), [contextTargets]);
  return null;
}

function renderHost(enablePreviewPanel: boolean) {
  render(
    <ChatEntityPanelProvider>
      <OwnProfileContext />
      <ChatEntityRightPanelHost
        enablePreviewPanel={enablePreviewPanel}
        enableChatEntityPanels
        profileId='profile-1'
        profileContext={{ id: 'profile-1', displayName: 'Test Artist' }}
      />
    </ChatEntityPanelProvider>
  );
}

it.each([
  { enablePreviewPanel: true, holdsColumn: false },
  { enablePreviewPanel: false, holdsColumn: true },
])(
  'own-profile card holds a column only without a preview: $enablePreviewPanel',
  async ({ enablePreviewPanel, holdsColumn }) => {
    onTargets.mockClear();
    registerRightPanel.mockClear();
    renderHost(enablePreviewPanel);
    await waitFor(() => expect(onTargets).toHaveBeenLastCalledWith(1));

    const panel = render(registerRightPanel.mock.calls.at(-1)?.[0] ?? null);
    expect(panel.queryByTestId('chat-rail-context-only-panel') !== null).toBe(
      holdsColumn
    );
  }
);

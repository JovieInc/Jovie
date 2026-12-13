import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PreviewPanelProvider } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  ChatEntityPanelProvider,
  useChatEntityPanel,
} from './ChatEntityPanelContext';
import { ChatEntityRightPanelHost } from './ChatEntityRightPanelHost';

const { useContactsQuery } = vi.hoisted(() => ({ useContactsQuery: vi.fn() }));

vi.mock('@/lib/queries/useContactsQuery', () => ({ useContactsQuery }));

function ContactPanel() {
  const { open } = useChatEntityPanel();
  const panel = useRightPanel();

  useEffect(() => {
    open({
      kind: 'contact',
      id: 'contact-1',
      label: 'Tour team',
      source: 'tool',
      focusKey: 'contact-1',
    });
  }, [open]);

  return (
    <>
      <ChatEntityRightPanelHost
        enableChatEntityPanels
        enablePreviewPanel={false}
        profileId='profile-1'
      />
      {panel}
    </>
  );
}

describe('ChatEntityRightPanelHost', () => {
  it.each([
    {
      isLoading: true,
      isError: false,
      fetchStatus: 'fetching',
      message: 'Loading contact…',
    },
    {
      isLoading: false,
      isError: false,
      fetchStatus: 'idle',
      message: 'No contact found for this profile.',
    },
    {
      isLoading: false,
      isError: true,
      fetchStatus: 'idle',
      message: 'Couldn’t load this contact.',
    },
    {
      isLoading: false,
      isError: false,
      fetchStatus: 'paused',
      message: 'You’re offline. Details will load when you reconnect.',
    },
  ])(
    'announces $message and supports keyboard dismissal',
    async ({ message, ...query }) => {
      useContactsQuery.mockReturnValue(query);
      const user = userEvent.setup();
      const { container } = render(
        <PreviewPanelProvider>
          <ChatEntityPanelProvider>
            <RightPanelProvider>
              <ContactPanel />
            </RightPanelProvider>
          </ChatEntityPanelProvider>
        </PreviewPanelProvider>
      );

      expect(await screen.findByRole('status')).toHaveTextContent(message);
      await expectNoA11yViolations(container);

      await user.tab();
      expect(
        screen.getByRole('button', { name: 'More actions' })
      ).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(
        screen.queryByLabelText('Contact details')
      ).not.toBeInTheDocument();
    }
  );
});

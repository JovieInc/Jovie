import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { PreviewPanelProvider } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { E2E_DASHBOARD_PROFILE_ID as profileId } from '@/lib/app-shell/e2e-dashboard-profile';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { queryKeys } from '@/lib/queries/keys';
import type { BillingStatusData } from '@/lib/queries/useBillingStatusQuery';
import type { DashboardContact } from '@/types/contacts';
import {
  type ChatEntityKind,
  ChatEntityPanelProvider,
  useChatEntityPanel,
} from './ChatEntityPanelContext';
import { ChatEntityRightPanelHost } from './ChatEntityRightPanelHost';

const contact: DashboardContact = {
  id: 'contact-1',
  creatorProfileId: profileId,
  role: 'bookings',
  personName: 'Tour team',
  territories: [],
  isActive: true,
  sortOrder: 0,
};

const release: ReleaseViewModel = {
  id: 'release-1',
  profileId,
  title: 'Afterglow',
  releaseType: 'single',
  status: 'released',
  slug: 'afterglow',
  smartLinkPath: '/r/afterglow',
  isExplicit: false,
  totalTracks: 1,
  providers: [],
};

const freeBilling: BillingStatusData = {
  isPro: false,
  plan: 'free',
  hasStripeCustomer: false,
  stripeSubscriptionId: null,
  stale: false,
  staleReason: null,
  trialStartedAt: null,
  trialEndsAt: null,
  trialNotificationsSent: 0,
};

interface PanelStoryProps {
  readonly state:
    | 'loading'
    | 'empty'
    | 'error'
    | 'partial'
    | 'offline'
    | 'restricted';
  readonly name?: string;
  readonly dir?: 'rtl';
}

function PanelContent({ kind }: { readonly kind: ChatEntityKind }) {
  const { open } = useChatEntityPanel();
  const panel = useRightPanel();

  useEffect(() => {
    const id = kind === 'release' ? release.id : contact.id;
    open({ kind, id, source: 'tool', focusKey: id });
  }, [kind, open]);

  return (
    <>
      <ChatEntityRightPanelHost
        enableChatEntityPanels
        enablePreviewPanel={false}
        profileId={profileId}
      />
      {panel}
    </>
  );
}

function PanelStory({ state, name, dir }: PanelStoryProps) {
  const [client] = useState(() => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, retryOnMount: false, refetchOnMount: false },
      },
    });
    const contactsKey = queryKeys.contacts.list(profileId);
    if (state === 'loading' || state === 'error') {
      void queryClient.prefetchQuery({
        queryKey: contactsKey,
        queryFn: () =>
          state === 'loading'
            ? new Promise<DashboardContact[]>(() => undefined)
            : Promise.reject(new Error('Fixture lookup failed')),
      });
    } else if (state === 'restricted') {
      queryClient.setQueryData(queryKeys.billing.status(), freeBilling);
      queryClient.setQueryData(queryKeys.releases.matrix(profileId), [release]);
    } else if (state !== 'offline') {
      queryClient.setQueryData(
        contactsKey,
        state === 'empty'
          ? []
          : [{ ...contact, personName: name ?? contact.personName }]
      );
    }
    return queryClient;
  });

  useEffect(() => {
    if (state !== 'offline') return;
    const wasOnline = onlineManager.isOnline();
    onlineManager.setOnline(false);
    return () => onlineManager.setOnline(wasOnline);
  }, [state]);

  return (
    <QueryClientProvider client={client}>
      <PreviewPanelProvider>
        <ChatEntityPanelProvider>
          <RightPanelProvider>
            <div dir={dir} className='h-96 w-80 max-w-full'>
              <PanelContent
                kind={state === 'restricted' ? 'release' : 'contact'}
              />
            </div>
          </RightPanelProvider>
        </ChatEntityPanelProvider>
      </PreviewPanelProvider>
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Chat/ChatEntityRightPanelHost',
  component: PanelStory,
} satisfies Meta<typeof PanelStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = { args: { state: 'loading' } };
export const Empty: Story = { args: { state: 'empty' } };
export const ErrorLookup: Story = { args: { state: 'error' } };
export const Partial: Story = { args: { state: 'partial' } };
export const LongContent: Story = {
  args: {
    state: 'partial',
    name: 'International touring and live production coordination team for the Afterglow anniversary shows',
  },
};
export const Offline: Story = { args: { state: 'offline' } };
export const PermissionDenied: Story = { args: { state: 'restricted' } };
export const Rtl: Story = {
  args: { state: 'partial', dir: 'rtl', name: 'فريق تنسيق الجولات الموسيقية' },
};

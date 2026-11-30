import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { withDashboardProviders } from '@/.storybook/dashboard-fixtures';
import { LiquidGlassMenu } from '@/components/features/dashboard/organisms/LiquidGlassMenu';
import { PmfSurveyCard } from '@/components/features/pmf-survey/PmfSurveyCard';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { primaryNavigation } from '@/features/dashboard/dashboard-nav';
import { OpportunityInboxPageClient } from './OpportunityInboxPageClient';

const navigation = primaryNavigation.map(item => ({
  id: item.id,
  label: item.name,
  href: item.href,
  icon: item.icon,
}));

const meta = {
  title: 'Dashboard/Opportunity Inbox/Survey Scroll',
  component: OpportunityInboxPageClient,
  parameters: { layout: 'fullscreen', nextjs: { appDirectory: true } },
  decorators: [withDashboardProviders],
  args: {
    inbox: {
      cards: [],
      emptyActionCards: [],
      availability: {
        suggestedActions: 'available',
        tourDates: 'not_requested',
      },
    },
  },
  render: args => (
    <div className='h-dvh'>
      <AppShellFrame
        sidebar={null}
        header={
          <header className='flex h-12 items-center px-4 font-semibold'>
            Home
          </header>
        }
        mobileBottomNav={
          <LiquidGlassMenu
            inFlow
            primaryItems={navigation.slice(0, 3)}
            expandedItems={navigation.slice(3)}
          />
        }
        main={
          <OpportunityInboxPageClient
            {...args}
            notices={
              <div className='shrink-0 px-6 pt-3'>
                <div className='max-w-xl'>
                  <PmfSurveyCard
                    onDismiss={async () => ({ ok: true })}
                    onSubmit={async () => ({ ok: true })}
                  />
                </div>
              </div>
            }
          />
        }
      />
    </div>
  ),
} satisfies Meta<typeof OpportunityInboxPageClient>;

export default meta;
type Story = StoryObj<typeof meta>;

export const DueSurvey: Story = {};

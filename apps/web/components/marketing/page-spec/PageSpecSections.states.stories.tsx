import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { PageSpecSections } from './PageSpecSections';

/**
 * Rendered states of the page-spec renderer. The default stories live in
 * PageSpecSections.stories.tsx. The renderer owns layout and copy only: the
 * surrounding route shell owns network, auth and submit failures, so those
 * states render the last known spec plus the owning surface's message.
 */
const PageFrame: Decorator = function PageFrame(Story) {
  return <div className='bg-page py-10'>{<Story />}</div>;
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page py-10'>
      <Story />
    </div>
  );
};

const heroSection = {
  id: 'hero',
  type: 'hero',
  background: 'base',
  title: 'One link for every release',
  body: 'Share a release once and let listeners pick where to play it.',
  cta: { label: 'Claim your profile', href: '/start' },
} as const;

const formSection = {
  id: 'claim',
  type: 'cta',
  mode: 'form',
  background: 'raised',
  title: 'Start your profile',
  microcopy: 'We only email you when your profile is ready.',
  field: 'email',
  submitLabel: 'Start',
} as const;

const meta = {
  title: 'Marketing/PageSpecSections/States',
  component: PageSpecSections,
  parameters: { layout: 'fullscreen' },
  args: { sections: [heroSection] },
  decorators: [PageFrame],
} satisfies Meta<typeof PageSpecSections>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A stored spec with no sections renders nothing. */
export const EmptySpec: Story = {
  args: { sections: [] },
};

/** The submit failed: the route shell reports it, the form keeps its input. */
export const ErrorSubmitFailed: Story = {
  args: { sections: [formSection] },
  render: args => (
    <div className='space-y-2'>
      <PageSpecSections {...args} />
      <p className='mx-auto max-w-3xl px-6 text-sm text-error-text'>
        We could not start your profile. Try again.
      </p>
    </div>
  ),
};

/** Long titles, bodies and a full feature list wrap without clipping. */
export const LongContentSpec: Story = {
  args: {
    sections: [
      {
        id: 'hero',
        type: 'hero',
        background: 'base',
        title:
          'Every release, every show, every way a fan can support you on one profile',
        body: 'Route every visitor to the next useful action, whether that is a new release, a nearby show, a tip or release alerts, without asking them to search for it or leave the page to find it.',
        cta: { label: 'Claim your profile', href: '/start' },
      },
      {
        id: 'faq',
        type: 'faq',
        background: 'raised',
        title: 'Questions artists ask before they start',
        items: [
          {
            id: 'cost',
            question: 'Does it cost anything to claim my artist profile?',
            answer:
              'Claiming is free. Verification confirms the profile belongs to you before anything on it changes.',
          },
          {
            id: 'links',
            question: 'Do I keep my existing smart links and analytics?',
            answer:
              'Yes. Your links keep resolving and every source that sent listeners stays attributed.',
          },
        ],
      },
    ],
  },
};

/** Offline: the route shell serves the last published spec it had. */
export const OfflineLastSpec: Story = {
  args: { sections: [heroSection] },
  render: args => (
    <div className='space-y-2'>
      <PageSpecSections {...args} />
      <p className='mx-auto max-w-3xl px-6 text-sm text-secondary-token'>
        You are offline. Showing the last published version of this page.
      </p>
    </div>
  ),
};

/** Permission: the form asks for an email the visitor already gave. */
export const PermissionAlreadyClaimed: Story = {
  args: { sections: [formSection] },
  render: args => (
    <div className='space-y-2'>
      <PageSpecSections {...args} />
      <p className='mx-auto max-w-3xl px-6 text-sm text-secondary-token'>
        This artist profile is already claimed. Sign in to manage it.
      </p>
    </div>
  ),
};

/** Right-to-left layout mirrors every section inside the same shell. */
export const RtlOverflow: Story = {
  args: { sections: [heroSection, formSection] },
  decorators: [RtlFrame],
};

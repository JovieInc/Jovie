import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect } from 'react';
import { expect, screen } from 'storybook/test';
import { AuthModalShell } from './AuthModalShell';

/**
 * The shell portals to the body, so a wrapping decorator cannot set the text
 * direction; the document itself carries it for the RTL story.
 */
function withBodyDirection() {
  return function BodyDirectionDecorator(Story: () => ReactNode) {
    useEffect(() => {
      const { dir, lang } = document.body;
      document.body.dir = 'rtl';
      document.body.lang = 'ar';
      return () => {
        document.body.dir = dir;
        document.body.lang = lang;
      };
    }, []);
    return <Story />;
  };
}

/**
 * State coverage for the intercepted auth modal; the default look lives in
 * AuthModalShell.stories.tsx.
 */
const meta = {
  title: 'Auth/AuthModalShell States',
  component: AuthModalShell,
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true },
  },
} satisfies Meta<typeof AuthModalShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: a shell with no status line and no provider list yet. */
export const Empty: Story = {
  args: {
    ariaLabel: 'Authentication',
    children: (
      <p className='text-sm text-secondary-token'>Preparing sign-in…</p>
    ),
  },
  play: async () => {
    await expect(screen.getByRole('dialog')).toHaveAccessibleName(
      'Authentication'
    );
  },
};

/** Partial: the continuing-with line is present before the form renders. */
export const Partial: Story = {
  args: {
    ariaLabel: 'Create your Jovie account',
    backButtonLabel: 'Back to chat',
    backDestination: '/start',
    statusRow: <span>Continuing with “Test prompt”</span>,
    children: (
      <p className='text-sm text-secondary-token'>Loading providers…</p>
    ),
  },
  play: async () => {
    await expect(screen.getByRole('dialog')).toHaveAccessibleName(
      'Create your Jovie account'
    );
  },
};

const LONG_PROMPT =
  'Sign in to continue building the release campaign for the new record, including the announcement copy, the presave link and the creator outreach plan.';

/** Long content: a long status line and a tall form scroll inside the panel. */
export const LongContent: Story = {
  args: {
    ariaLabel: 'Create your Jovie account',
    statusRow: <span>{LONG_PROMPT}</span>,
    children: (
      <div className='space-y-4'>
        {[1, 2, 3, 4, 5, 6].map(step => (
          <p key={step} className='text-sm text-secondary-token'>
            {step}. {LONG_PROMPT}
          </p>
        ))}
      </div>
    ),
  },
  play: async () => {
    await expect(screen.getByText(/1\. Sign in to continue/)).toBeVisible();
  },
};

/** RTL overflow: Arabic copy keeps the back control at the start edge. */
export const RtlOverflow: Story = {
  decorators: [withBodyDirection()],
  args: {
    ariaLabel: 'إنشاء حسابك في Jovie',
    backButtonLabel: 'العودة إلى المحادثة',
    statusRow: <span>المتابعة مع «اختبار»</span>,
    children: <p className='text-sm text-secondary-token'>متابعة بالبريد</p>,
  },
  play: async () => {
    await expect(screen.getByText('العودة إلى المحادثة')).toBeVisible();
  },
};

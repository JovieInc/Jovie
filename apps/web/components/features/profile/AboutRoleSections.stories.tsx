import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { AboutRoleSections } from './AboutRoleSections';
import {
  ABOUT_ROLE_STORY_CONTACT_HREF,
  ABOUT_ROLE_STORY_CONTENT,
} from './about-role-story-fixture';

const DarkProfileFrame: Decorator = function DarkProfileFrame(Story) {
  return (
    <div className='max-w-md space-y-5 bg-base p-6'>
      <Story />
    </div>
  );
};

const RtlProfileFrame: Decorator = function RtlProfileFrame(Story) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Profile/AboutRoleSections',
  component: AboutRoleSections,
  parameters: { layout: 'fullscreen' },
  args: {
    content: ABOUT_ROLE_STORY_CONTENT.model,
    contactHref: ABOUT_ROLE_STORY_CONTACT_HREF,
  },
  decorators: [DarkProfileFrame],
} satisfies Meta<typeof AboutRoleSections>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Author: Story = {
  args: { content: ABOUT_ROLE_STORY_CONTENT.author },
};

export const Model: Story = {};

export const Actor: Story = {
  args: { content: ABOUT_ROLE_STORY_CONTENT.actor },
};

export const Athlete: Story = {
  args: { content: ABOUT_ROLE_STORY_CONTENT.athlete },
};

export const Founder: Story = {
  args: { content: ABOUT_ROLE_STORY_CONTENT.founder },
};

/** Empty: blocks with no data are left out, so only Details renders. */
export const Empty: Story = {
  args: {
    content: {
      role: 'model',
      lead: null,
      details: [],
      contacts: [],
    },
  },
};

/** Long content: long agency names and values wrap under themselves. */
export const LongContent: Story = {
  args: { content: ABOUT_ROLE_STORY_CONTENT.longContent },
};

/** Permission denied: no contact route, so no Book or Contact action. */
export const PermissionDenied: Story = {
  args: { contactHref: null },
};

export const RtlOverflow: Story = {
  args: { content: ABOUT_ROLE_STORY_CONTENT.longContent },
  decorators: [RtlProfileFrame],
};

import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient } from '@tanstack/react-query';
import {
  LIBRARY_WORK_FIXTURE_VERSIONS,
  LIBRARY_WORK_FIXTURE_WORK_REF,
} from '@/lib/screen-cert/library-work-versions-fixture';
import { LibraryAddVersion } from './LibraryAddVersion';

const narrow: Decorator = Story => (
  <div className='w-80 bg-base p-4'>
    <Story />
  </div>
);

const meta = {
  title: 'Library/LibraryAddVersion',
  component: LibraryAddVersion,
  decorators: [narrow],
  args: {
    workRef: LIBRARY_WORK_FIXTURE_WORK_REF,
    view: LIBRARY_WORK_FIXTURE_VERSIONS,
    queryClient: new QueryClient(),
  },
} satisfies Meta<typeof LibraryAddVersion>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The Add Version row under an existing stack. */
export const UnderVersions: Story = {};

/** A release with no stack yet: the row is the first way in. */
export const FirstVersion: Story = {
  args: {
    view: {
      ...LIBRARY_WORK_FIXTURE_VERSIONS,
      source: 'empty',
      versions: [],
      groups: [],
    },
  },
};

/** Read-only inspector: the row is visible but cannot open the picker. */
export const Disabled: Story = { args: { disabled: true } };

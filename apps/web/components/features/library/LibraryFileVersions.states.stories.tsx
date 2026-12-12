import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { expect, within } from 'storybook/test';
import type { WorkVersionStackView } from '@/lib/library/version-stacks';
import { workVersionsQueryKey } from '@/lib/queries/useWorkVersionsQuery';
import {
  LIBRARY_WORK_FIXTURE_VERSIONS,
  LIBRARY_WORK_FIXTURE_WORK_REF,
} from '@/lib/screen-cert/library-work-versions-fixture';
import { LibraryFileVersions } from './LibraryFileVersions';

const KEY = workVersionsQueryKey(LIBRARY_WORK_FIXTURE_WORK_REF);

function frame(Story: ComponentType) {
  return (
    <div className='w-80 bg-base p-4 text-primary-token'>
      <Story />
    </div>
  );
}

/** A client whose cache already holds the stack, so no request runs. */
function withStack(stack: WorkVersionStackView): Decorator {
  return function WithStack(Story) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryDefaults(KEY, { staleTime: Number.POSITIVE_INFINITY });
    client.setQueryData(KEY, stack);
    return (
      <QueryClientProvider client={client}>{frame(Story)}</QueryClientProvider>
    );
  };
}

/** A client with no cached stack: the pending query renders nothing. */
const withPendingStack: Decorator = function WithPendingStack(Story) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        queryFn: () => new Promise<WorkVersionStackView>(() => {}),
      },
    },
  });
  return (
    <QueryClientProvider client={client}>{frame(Story)}</QueryClientProvider>
  );
};

/** A client whose stack read already failed. */
const withFailedStack: Decorator = function WithFailedStack(Story) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryDefaults(KEY, {
    retry: false,
    queryFn: () => Promise.reject(new Error('Failed to load versions')),
  });
  return (
    <QueryClientProvider client={client}>{frame(Story)}</QueryClientProvider>
  );
};

const PARTIAL_STACK: WorkVersionStackView = {
  ...LIBRARY_WORK_FIXTURE_VERSIONS,
  groups: LIBRARY_WORK_FIXTURE_VERSIONS.groups.map(group => ({
    version: { ...group.version, fileName: '', durationMs: null },
    children: [],
  })),
};

const meta = {
  title: 'Library/LibraryFileVersions/States',
  component: LibraryFileVersions,
  args: { workRef: LIBRARY_WORK_FIXTURE_WORK_REF },
} satisfies Meta<typeof LibraryFileVersions>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the stack query is pending, so the section renders nothing. */
export const LoadingStack: Story = {
  decorators: [withPendingStack],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByTestId('library-file-versions')
    ).toBeNull();
  },
};

/** Empty: the work has no version stack yet, so only Add Version shows. */
export const EmptyNoStack: Story = {
  decorators: [
    withStack({
      ...LIBRARY_WORK_FIXTURE_VERSIONS,
      source: 'empty',
      versions: [],
      groups: [],
      master: null,
    }),
  ],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByTestId('library-file-versions')
    ).toBeInTheDocument();
  },
};

/** Error: a failed stack read never breaks the Files list above. */
export const ErrorStackFailed: Story = {
  decorators: [withFailedStack],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByTestId('library-file-versions')
    ).toBeNull();
  },
};

/** Partial: versions with no stored file name or duration. */
export const PartialMissingFileNames: Story = {
  decorators: [withStack(PARTIAL_STACK)],
};

/** Long content: a long file name inside the version row. */
export const LongContentFileName: Story = {
  decorators: [
    withStack({
      ...LIBRARY_WORK_FIXTURE_VERSIONS,
      groups: LIBRARY_WORK_FIXTURE_VERSIONS.groups.map(group => ({
        ...group,
        version: {
          ...group.version,
          fileName:
            'take-me-over-final-mastered-mix-3-2026-remaster-from-the-original-session-tapes.wav',
        },
      })),
    }),
  ],
};

/** Offline: the stack read never reaches the network and renders nothing. */
export const OfflineStackUnavailable: Story = {
  decorators: [withFailedStack],
};

/** Rtl: the version history mirrors under a right-to-left document. */
export const RtlVersions: Story = {
  decorators: [
    withStack(LIBRARY_WORK_FIXTURE_VERSIONS),
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

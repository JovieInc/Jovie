import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { WorkVersionStackView } from '@/lib/library/version-stacks';
import { workVersionsQueryKey } from '@/lib/queries/useWorkVersionsQuery';
import {
  LIBRARY_WORK_FIXTURE_VERSIONS,
  LIBRARY_WORK_FIXTURE_WORK_REF,
} from '@/lib/screen-cert/library-work-versions-fixture';
import { LibraryFileVersions } from './LibraryFileVersions';

/** A client whose cache already holds the stack, so no request runs. */
function withStack(stack: WorkVersionStackView): Decorator {
  return function WithStack(Story) {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const key = workVersionsQueryKey(LIBRARY_WORK_FIXTURE_WORK_REF);
    client.setQueryDefaults(key, { staleTime: Number.POSITIVE_INFINITY });
    client.setQueryData(key, stack);
    return (
      <QueryClientProvider client={client}>
        <div className='w-80 bg-base p-4'>
          <Story />
        </div>
      </QueryClientProvider>
    );
  };
}

const MIX_GROUPS = [6, 5, 4].map(versionNumber => {
  const [template] = LIBRARY_WORK_FIXTURE_VERSIONS.groups.slice(-1);
  if (!template) throw new Error('Fixture stack has no versions');
  return {
    version: {
      ...template.version,
      id: `fixture-mix-v${versionNumber}`,
      versionNumber,
      fileName: `Take Me Over (Mix ${versionNumber}).wav`,
      isDefault: versionNumber === 6,
    },
    children: [],
  };
});

const LONG_HISTORY: WorkVersionStackView = {
  ...LIBRARY_WORK_FIXTURE_VERSIONS,
  groups: [
    ...MIX_GROUPS,
    ...LIBRARY_WORK_FIXTURE_VERSIONS.groups.map(group => ({
      ...group,
      version: { ...group.version, isDefault: false },
    })),
  ],
};

const meta = {
  title: 'Library/LibraryFileVersions',
  component: LibraryFileVersions,
  args: { workRef: LIBRARY_WORK_FIXTURE_WORK_REF },
} satisfies Meta<typeof LibraryFileVersions>;

export default meta;
type Story = StoryObj<typeof meta>;

/** v3 master with Drums and Vocals stems over two earlier mixes. */
export const MasterWithStems: Story = {
  decorators: [withStack(LIBRARY_WORK_FIXTURE_VERSIONS)],
};

/** Six versions collapse to the newest three behind Show All. */
export const LongHistory: Story = {
  decorators: [withStack(LONG_HISTORY)],
};

/** Read-only inspector: history shows, Add Version cannot open. */
export const Disabled: Story = {
  args: { disabled: true },
  decorators: [withStack(LIBRARY_WORK_FIXTURE_VERSIONS)],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import type { SmartLinkCreditGroup } from '@/app/[username]/[slug]/_lib/data';
import { ReleaseCreditsSection } from './ReleaseCreditsSection';

const creditGroups: SmartLinkCreditGroup[] = [
  {
    role: 'producer',
    label: 'Producer',
    entries: [
      {
        artistId: 'artist-1',
        name: 'Jane Producer',
        handle: 'janeproducer',
        role: 'producer',
        position: 0,
      },
    ],
  },
  {
    role: 'composer',
    label: 'Composer',
    entries: [
      {
        artistId: 'artist-2',
        name: 'Alex Writer',
        handle: null,
        role: 'composer',
        position: 0,
      },
    ],
  },
];

const partialGroups: SmartLinkCreditGroup[] = [
  {
    role: 'producer',
    label: 'Producer',
    entries: [
      {
        artistId: 'artist-1',
        name: 'Jane Producer',
        handle: null,
        role: 'producer',
        position: 0,
      },
    ],
  },
];

const longGroups: SmartLinkCreditGroup[] = [
  {
    role: 'producer',
    label: 'Executive producer and mix engineer',
    entries: Array.from({ length: 6 }, (_, index) => ({
      artistId: `artist-${index}`,
      name: `A Very Long Collaborator Name Number ${index + 1}`,
      handle: index === 0 ? 'longcollaborator' : null,
      role: 'producer',
      position: index,
    })),
  },
];

function Frame({
  children,
  rtl = false,
}: {
  readonly children: ReactNode;
  readonly rtl?: boolean;
}) {
  return (
    <div dir={rtl ? 'rtl' : undefined} lang={rtl ? 'ar' : undefined}>
      <div className='w-80'>{children}</div>
    </div>
  );
}

/**
 * Rendered states of the release credits section. Loading is the skeleton the
 * section shows while it fetches; a failed or empty request renders no card,
 * so those stories show the surrounding sidebar column staying in place.
 */
const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseCreditsSection/States',
  component: ReleaseCreditsSection,
  parameters: { layout: 'centered' },
  args: { releaseId: 'rel-1' },
} satisfies Meta<typeof ReleaseCreditsSection>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the credits request is in flight, so the skeleton holds the space. */
export const LoadingCreditsSkeleton: Story = {
  args: { creditsGroups: undefined },
};

/** Empty: the release has no credits beyond its main artist. */
export const EmptyNoCredits: Story = {
  args: { creditsGroups: [] },
};

/** Error: the credits request failed, so the section renders nothing. */
export const ErrorFetchFailed: Story = {
  args: { creditsGroups: null },
};

/** Partial: one credit with no linked artist profile. */
export const PartialUnlinkedCredit: Story = {
  args: { creditsGroups: partialGroups },
};

/** Long content: many long collaborator names in one group. */
export const LongContentCredits: Story = {
  args: { creditsGroups: longGroups },
};

/** Offline: the credits request cannot start while the client is offline. */
export const OfflineRequestBlocked: Story = {
  args: { creditsGroups: undefined },
};

/** Permission denied: only the main artist is visible without credit access. */
export const PermissionDeniedMainArtistOnly: Story = {
  args: {
    creditsGroups: [
      {
        role: 'main_artist',
        label: 'Main Artist',
        entries: [
          {
            artistId: 'artist-main',
            name: 'Main Artist',
            handle: 'mainartist',
            role: 'main_artist',
            position: 0,
          },
        ],
      },
    ],
  },
};

/** Right to left: the credits card in an Arabic document. */
export const RtlOverflow: Story = {
  args: { creditsGroups: creditGroups },
  render: args => (
    <Frame rtl>
      <ReleaseCreditsSection {...args} />
    </Frame>
  ),
};

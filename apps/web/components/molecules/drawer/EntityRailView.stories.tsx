import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn, userEvent, within } from 'storybook/test';
import { EntityHeaderThumbnail } from './EntityHeader';
import { EntityRail, type EntityRailProps } from './EntityRailView';
import {
  type EntityRailEntityConfig,
  type EntityRailEntityType,
  ENTITY_RAIL_ENTITY_TABLE as registry,
} from './entityRailDefinition';

const meta = {
  title: 'Molecules/Drawer/EntityRailView',
  component: EntityRail,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='flex h-screen justify-end bg-surface-0'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EntityRail>;
export default meta;
type Story = StoryObj<typeof meta>;
const release = registry.release({
  identity: {
    title: 'Night Ferry',
    who: 'Ivo Lindqvist · Released',
    facts: 'Electronic',
    picture: (
      <EntityHeaderThumbnail
        variant='artwork'
        size={56}
        name='Night Ferry'
        src='/img/demo-artists/ivo-lindqvist/night-ferry.webp'
      />
    ),
  },
  keyValues: [
    { label: 'Total clicks', value: 12400 },
    { label: 'Last 7 days', value: 328 },
  ],
  primary: {
    kind: 'link',
    url: 'https://jov.ie/ivo/night-ferry',
    visibility: 'Public',
    changeVisibility: fn(),
  },
  details: [
    {
      kind: 'properties',
      items: [
        { label: 'Release date', value: 'Jan 8, 2026' },
        { label: 'Type', value: 'Single' },
        { label: 'Tracks', value: 1 },
        { label: 'Length', value: '3:48' },
        { label: 'Label', value: 'Harbor Lights' },
      ],
    },
  ],
  providers: ['Spotify', 'Deezer', 'Tidal'].map(label => ({
    label,
    provider: label.toLowerCase(),
    url: 'https://example.com/' + label,
  })),
});
const fan = registry.fan({
  identity: {
    title: 'Mara Okafor',
    who: 'Fan · Subscribed',
    facts: 'London',
    picture: (
      <EntityHeaderThumbnail variant='person' size={56} name='Mara Okafor' />
    ),
  },
  keyValues: [
    { label: 'Visits', value: 12 },
    { label: 'Purchases', value: 1 },
    { label: 'Tips', value: 0 },
  ],
  primary: { kind: 'value', value: 'mara@example.com' },
  activity: [
    {
      kind: 'activity',
      items: [
        'Opened Night Ferry',
        'Visited the profile',
        'Subscribed by email',
      ].map((object, index) => ({
        id: object,
        actor: '',
        verb: '',
        object,
        at: '2026-01-08T1' + (5 - index) + ':00:00Z',
      })),
    },
  ],
  details: [
    { kind: 'properties', items: [{ label: 'Device', value: 'Mobile' }] },
  ],
  sources: [{ kind: 'text', text: 'Newsletter' }],
});
const profile = registry['artist-profile']({
  identity: {
    title: 'Ivo Lindqvist',
    who: '@ivo',
    facts: 'Electronic',
    picture: (
      <EntityHeaderThumbnail variant='person' size={56} name='Ivo Lindqvist' />
    ),
  },
  primary: {
    kind: 'link',
    url: 'https://jov.ie/ivo',
    visibility: 'Public',
    changeVisibility: fn(),
  },
  keyValues: [
    { label: 'Visits', value: 0 },
    { label: 'Link Clicks', value: 0 },
  ],
  tabs: [
    {
      id: 'links',
      label: 'Links',
      sections: [
        {
          kind: 'rows',
          items: [
            {
              label: 'Spotify',
              provider: 'spotify',
              url: 'https://example.com/music',
            },
          ],
        },
      ],
    },
    {
      id: 'details',
      label: 'Details',
      sections: [
        { kind: 'properties', items: [{ label: 'City', value: 'London' }] },
      ],
    },
  ],
});
export const Profile: Story = {
  args: {
    entityType: 'artist-profile',
    data: profile,
    isOpen: true,
    onClose: fn(),
  },
};
function story(
  entityType: 'fan' | 'release',
  state?: EntityRailProps['state'],
  data: EntityRailEntityConfig | null = entityType === 'fan' ? fan : release
): Story {
  return { args: { entityType, data, state, isOpen: true, onClose: fn() } };
}
export const Release = story('release');
export const Fan = story('fan');
export const FanLoading = story('fan', 'loading');
export const ReleaseLoading = story('release', 'loading');
export const ReleaseEmpty = story('release', undefined, null);
export const FanEmpty = story('fan', undefined, null);
export const ReleaseLocked = story('release', 'locked');
export const FanLocked = story('fan', 'locked');
export const ReleaseNotShared = story('release', 'unshared');
export const FanNotShared = story('fan', 'unshared');
export const ReleaseFailed = story('release', { retry: fn() });
export const FanFailed = story('fan', { retry: fn() });
function editing(kind: 'release' | 'fan', failure: boolean) {
  const result = story(kind, undefined, {
    ...(kind === 'release' ? release : fan),
    tabs: [
      {
        id: 'details',
        label: 'Details',
        sections: [
          { kind: 'text', label: 'Sources', retry: fn() },
          {
            kind: 'properties',
            items: [
              {
                label: 'Notes',
                value: 'Local draft',
                editor: {
                  kind: 'text',
                  save: async () => {
                    if (failure) throw new Error('Offline');
                    await new Promise(() => {});
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  });
  return {
    ...result,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement.ownerDocument.body);
      await userEvent.click(
        await canvas.findByRole('button', { name: /Edit Notes:/ })
      );
      await userEvent.type(canvas.getByRole('textbox'), ' updated{Enter}');
    },
  } satisfies Story;
}
export const FanSaving = editing('fan', false);
export const ReleaseSaving = editing('release', false);
export const FanSaveFailed = editing('fan', true);
export const ReleaseSaveFailed = editing('release', true);

const key = { label: 'Visits', value: 1 };
function GeometryMatrix() {
  const [index, setIndex] = useState(0);
  const cases = (Object.keys(registry) as EntityRailEntityType[]).flatMap(
    kind =>
      [
        'full',
        'loading',
        'no-values',
        'no-link',
        'long',
        'single',
        'one',
        'two',
        'three',
      ].map(mode => ({ kind, mode }))
  );
  const { kind, mode } = cases[index];
  const base =
    kind === 'artist-profile'
      ? profile
      : kind === 'fan' || kind === 'visitor'
        ? fan
        : release;
  const fixture: EntityRailEntityConfig = {
    ...base,
    identity: {
      ...base.identity,
      title: mode === 'long' ? 'Night Ferry '.repeat(40) : base.identity.title,
    },
    keyValues:
      mode === 'no-values'
        ? undefined
        : mode === 'one'
          ? [key]
          : mode === 'two'
            ? release.keyValues
            : mode === 'three'
              ? fan.keyValues
              : base.keyValues,
    primary: mode === 'no-link' ? undefined : base.primary,
    tabs:
      mode === 'single'
        ? [
            {
              id: 'details',
              label: 'Details',
              sections: [{ kind: 'text', text: 'Details' }],
            },
          ]
        : base.tabs,
  };
  const data =
    kind === 'fan' ||
    kind === 'visitor' ||
    kind === 'release' ||
    kind === 'work'
      ? fixture
      : registry[kind](fixture);
  return (
    <>
      <button
        type='button'
        data-testid='next-case'
        data-total={cases.length}
        onClick={() => setIndex(index + 1)}
      >
        {kind} {mode}
      </button>
      <EntityRail
        data-testid={kind + '-' + mode}
        entityType={kind}
        state={mode === 'loading' ? 'loading' : undefined}
        isOpen
        onClose={fn()}
        data={data}
      />
    </>
  );
}
export const Geometry: Story = { ...Release, render: () => <GeometryMatrix /> };
export const Loading = story('release', 'loading');
export const Empty = story('fan', undefined, null);
export const Offline = story('release', { retry: fn() });
export const PermissionDenied = story('fan', 'locked');
export const Partial: Story = {
  ...Release,
  args: { ...Release.args, data: { identity: release.identity } },
};
export const LongContent: Story = {
  ...Release,
  args: {
    ...Release.args,
    data: { ...release, identity: { title: 'Night Ferry '.repeat(20) } },
  },
};
export const Rtl: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

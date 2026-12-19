import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type {
  KitArtboardView,
  KitCollection,
} from '@/lib/kits/kit-artboard-types';
import { KitArtboard } from './KitArtboard';

const SHOTS = [
  '/images/mock-profile/tim-white-dont-look-down-hero.jpg',
  '/images/avatars/tim-white-founder.jpg',
  '/images/mock-profile/tim-white-dont-look-down-card.jpg',
  '/images/avatars/tim-white.jpg',
  '/images/demo/artwork-1.png',
];
const demo = (n: number) => SHOTS[n - 1] ?? SHOTS[0];
const merch = (name: string) => `/images/merch/${name}-mockup.webp`;

const frames = [
  {
    id: 'a',
    col: 0,
    art: 1,
    decision: 'kept' as const,
    keptShotId: '77777777-7777-4777-8777-777777777777',
  },
  { id: 'b', col: 1, art: 2, decision: 'pending' as const, keptShotId: null },
  { id: 'c', col: 2, art: 3, decision: 'pending' as const, keptShotId: null },
  { id: 'd', col: 3, art: 4, decision: 'passed' as const, keptShotId: null },
].map(f => ({
  id: f.id,
  cell: { col: f.col, row: 0 },
  decision: f.decision,
  regions:
    f.id === 'b'
      ? [
          {
            id: 'r1',
            rect: { x: 0.3, y: 0.55, w: 0.42, h: 0.38 },
            note: 'Swap to the Deep End hoodie',
          },
        ]
      : [],
  shot: {
    keptShotId: f.keptShotId,
    assetVersionId: '55555555-5555-4555-8555-555555555555',
    url: demo(f.art),
    width: 1080,
    height: 1350,
  },
}));

const board: KitArtboardView = {
  artboardId: 'board-1',
  kitId: '11111111-1111-4111-8111-111111111111',
  head: {
    revision: 9,
    parentRevision: 8,
    restoredFrom: null,
    operation: null,
    state: { columns: 4, frames },
  },
  revisions: [9, 8, 7, 6].map(revision => ({
    revision,
    operationType: 'decide',
    restoredFrom: null,
    createdAt: '2026-12-19T18:00:00.000Z',
  })),
};

const collection: KitCollection = {
  kit: {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Spring retargeting kit',
  },
  elements: [
    {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'C03 Maya',
      elementType: 'model',
      importPurpose: 'model',
      purposeSource: 'auto',
      pinnedVersionId: '33333333-3333-4333-8333-333333333333',
      version: 2,
      coverUrl: demo(2),
    },
    {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Deep End hoodie',
      elementType: 'outfit',
      importPurpose: 'outfit',
      purposeSource: 'auto',
      pinnedVersionId: '66666666-6666-4666-8666-666666666666',
      version: 1,
      coverUrl: merch('the-deep-end-hoodie'),
    },
    {
      id: '88888888-8888-4888-8888-888888888888',
      name: 'Rooftop at dusk',
      elementType: 'location',
      importPurpose: 'location',
      purposeSource: 'person',
      pinnedVersionId: '99999999-9999-4999-8999-999999999999',
      version: 1,
      coverUrl: demo(1),
    },
    {
      id: '00000000-0000-4000-8000-000000000000',
      name: 'Logo cap',
      elementType: 'prop',
      importPurpose: 'avoid',
      purposeSource: 'person',
      pinnedVersionId: '55555555-5555-4555-8555-555555555555',
      version: 1,
      coverUrl: merch('take-me-over-cap'),
    },
  ],
  keptShots: [],
};

const meta = {
  title: 'App/Library/Kit Artboard',
  component: KitArtboard,
  parameters: { layout: 'fullscreen' },
  args: { initialBoard: board, collection },
} satisfies Meta<typeof KitArtboard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Review: Story = {};

export const Empty: Story = {
  args: {
    initialBoard: {
      ...board,
      head: { ...board.head, state: { columns: 4, frames: [] } },
    },
    collection: { ...collection, elements: [] },
  },
};

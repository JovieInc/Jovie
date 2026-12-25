import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { KitArtboard } from './KitArtboard';
import {
  KIT_ARTBOARD_FIXTURE_BOARD as board,
  KIT_ARTBOARD_FIXTURE_COLLECTION as collection,
} from './kit-artboard-fixture';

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

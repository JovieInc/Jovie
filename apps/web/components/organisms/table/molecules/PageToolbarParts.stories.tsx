import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArrowUpDown, Columns3, Filter, LayoutGrid, Plus } from 'lucide-react';
import { expect, within } from 'storybook/test';
import {
  PAGE_TOOLBAR_ICON_CLASS,
  PAGE_TOOLBAR_META_TEXT_CLASS,
  PageToolbar,
  PageToolbarActionButton,
  PageToolbarTabButton,
} from './PageToolbar';
import {
  PageToolbarDivider,
  PageToolbarFilterChip,
  PageToolbarPrimaryAction,
} from './PageToolbarParts';

const meta: Meta<typeof PageToolbarFilterChip> = {
  title: 'Organisms/Table/PageToolbarParts',
  component: PageToolbarFilterChip,
  parameters: { layout: 'padded' },
  args: { field: 'Status', value: 'Released', onRemove: () => {} },
};

export default meta;
type Story = StoryObj<typeof PageToolbarFilterChip>;

export const FilterChip: Story = {};

export const Divider: Story = {
  render: () => (
    <div className='flex items-center'>
      <span className={PAGE_TOOLBAR_META_TEXT_CLASS}>Left</span>
      <PageToolbarDivider />
      <span className={PAGE_TOOLBAR_META_TEXT_CLASS}>Right</span>
    </div>
  ),
};

export const PrimaryAction: Story = {
  render: () => (
    <PageToolbarPrimaryAction
      label='Add'
      icon={<Plus className={PAGE_TOOLBAR_ICON_CLASS} aria-hidden='true' />}
    />
  ),
};

/** The canonical anatomy every app toolbar migrates onto. */
export const CanonicalToolbar: Story = {
  render: () => (
    <PageToolbar
      data-testid='canonical-toolbar'
      tabs={
        <>
          <PageToolbarTabButton label='All' active />
          <PageToolbarTabButton label='Ideas' />
          <PageToolbarTabButton label='In Progress' />
          <PageToolbarTabButton label='Out' />
        </>
      }
      filters={
        <>
          <PageToolbarActionButton
            label='Filter'
            iconOnly
            icon={<Filter className={PAGE_TOOLBAR_ICON_CLASS} />}
          />
          <PageToolbarFilterChip
            field='Type'
            value='Releases'
            onRemove={() => {}}
          />
          <PageToolbarFilterChip
            field='Status'
            value='Released'
            onRemove={() => {}}
          />
        </>
      }
      meta={<span className={PAGE_TOOLBAR_META_TEXT_CLASS}>42 Releases</span>}
      view={
        <>
          <PageToolbarActionButton
            label='Sort'
            iconOnly
            icon={<ArrowUpDown className={PAGE_TOOLBAR_ICON_CLASS} />}
          />
          <PageToolbarActionButton
            label='Columns'
            iconOnly
            icon={<Columns3 className={PAGE_TOOLBAR_ICON_CLASS} />}
          />
          <PageToolbarActionButton
            label='Grid view'
            iconOnly
            icon={<LayoutGrid className={PAGE_TOOLBAR_ICON_CLASS} />}
          />
        </>
      }
      primaryAction={
        <PageToolbarPrimaryAction
          label='Add'
          icon={<Plus className={PAGE_TOOLBAR_ICON_CLASS} aria-hidden='true' />}
        />
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heights = canvas
      .getAllByRole('button')
      // A chip's remove x sits inside the 28px chip, not beside it.
      .filter(
        button => !button.getAttribute('aria-label')?.startsWith('Remove')
      )
      .map(button => Math.round(button.getBoundingClientRect().height));
    // Every control shares one height; nothing sits taller than its neighbours.
    await expect(new Set(heights).size).toBe(1);
  },
};

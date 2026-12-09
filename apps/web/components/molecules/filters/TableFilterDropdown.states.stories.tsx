import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import type {
  TableFilterDropdownCategory,
  TableFilterDropdownProps,
} from './TableFilterDropdown';
import { TableFilterDropdown } from './TableFilterDropdown';

type FilterId = 'active' | 'draft' | 'spotify' | 'apple_music';

const TypedTableFilterDropdown: (
  props: TableFilterDropdownProps<FilterId>
) => React.JSX.Element = TableFilterDropdown;

const longCategories: readonly TableFilterDropdownCategory<FilterId>[] = [
  {
    id: 'status',
    label: 'Release lifecycle status',
    iconName: 'Hash',
    selectedIds: ['active'],
    onToggle: () => undefined,
    options: [
      {
        id: 'active',
        label: 'Active and visible on every connected platform',
        count: 1204,
      },
      {
        id: 'draft',
        label: 'Draft with an unpublished delivery pipeline',
        count: 987,
      },
    ],
  },
];

const partialCategories: readonly TableFilterDropdownCategory<FilterId>[] = [
  {
    id: 'provider',
    label: 'Provider',
    iconName: 'Globe',
    selectedIds: [],
    onToggle: () => undefined,
    options: [{ id: 'spotify', label: 'Spotify' }],
  },
];

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

const openMenu: Story['play'] = async ({ canvasElement }) => {
  const trigger = canvasElement.querySelector<HTMLButtonElement>(
    'button[aria-pressed]'
  );
  trigger?.dispatchEvent(
    new PointerEvent('pointerdown', {
      bubbles: true,
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    })
  );
};

/**
 * Rendered states of the toolbar filter menu: one sparse category, labels far
 * wider than the menu column, and the trigger in a right-to-left layout.
 */
const meta = {
  title: 'Molecules/Filters/TableFilterDropdown/States',
  component: TypedTableFilterDropdown,
  parameters: { layout: 'centered' },
  args: {
    categories: partialCategories,
    headerLabel: 'Filter Releases',
    modal: false,
  },
} satisfies Meta<typeof TypedTableFilterDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: one category with a single option and no counts. */
export const PartialSingleOption: Story = {
  render: args => <TableFilterDropdown {...args} />,
  play: openMenu,
};

/** Long content: category and option labels wider than the menu. */
export const LongContentLabels: Story = {
  args: { categories: longCategories },
  render: args => <TableFilterDropdown {...args} />,
  play: openMenu,
};

/** Right to left: the filter trigger in an Arabic toolbar. */
export const RtlOverflow: Story = {
  args: { categories: partialCategories },
  render: args => <TableFilterDropdown {...args} />,
  decorators: [RtlFrame],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Grid3x3, LayoutList, Table2 } from 'lucide-react';
import { ViewModeSlider, type ViewModeSliderOption } from './ViewModeSlider';

type LibraryViewMode = 'grid' | 'list' | 'table';

const OPTIONS: readonly ViewModeSliderOption<LibraryViewMode>[] = [
  { value: 'grid', label: 'Grid View', icon: Grid3x3 },
  { value: 'list', label: 'List View', icon: LayoutList },
  { value: 'table', label: 'Table View', icon: Table2 },
];

const MANY_OPTIONS: readonly ViewModeSliderOption<string>[] = [
  { value: 'grid', label: 'Grid View', icon: Grid3x3 },
  { value: 'list', label: 'List View', icon: LayoutList },
  { value: 'table', label: 'Table View', icon: Table2 },
  { value: 'board', label: 'Board View', icon: Grid3x3 },
  { value: 'calendar', label: 'Calendar View', icon: LayoutList },
  { value: 'timeline', label: 'Timeline View', icon: Table2 },
  { value: 'gallery', label: 'Gallery View', icon: Grid3x3 },
  { value: 'map', label: 'Map View', icon: Table2 },
];

/** State coverage for the segmented view slider; Default lives in ViewModeSlider.stories.tsx. */
const meta = {
  title: 'Organisms/Table/ViewModeSlider States',
  component: ViewModeSlider,
  parameters: { layout: 'centered' },
  args: {
    'aria-label': 'Library View',
    value: 'grid',
    onChange: () => undefined,
    options: OPTIONS,
  },
} satisfies Meta<typeof ViewModeSlider>;

export default meta;
type Story = StoryObj<typeof meta>;

/** LongContent: more modes than the toolbar usually carries, so the indicator must re-measure. */
export const LongContentManyModes: Story = {
  args: {
    value: 'timeline',
    options: MANY_OPTIONS,
  },
};

/** RtlOverflow: the control mounted in a right-to-left toolbar. */
export const RtlArabicToolbar: Story = {
  render: args => (
    <div dir='rtl' lang='ar' className='flex items-center gap-2'>
      <ViewModeSlider {...args} />
    </div>
  ),
};

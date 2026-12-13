import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { StatusCell } from './StatusCell';

function Frame({
  children,
  rtl = false,
}: {
  readonly children: ReactNode;
  readonly rtl?: boolean;
}) {
  return (
    <div dir={rtl ? 'rtl' : undefined} lang={rtl ? 'ar' : undefined}>
      {children}
    </div>
  );
}

/**
 * Rendered states of the row status cell: no status yet, a failed status, a
 * long label in a narrow column, and the cell in a right-to-left table.
 */
const meta = {
  title: 'Design System/Data Grid/Cells/StatusCell/States',
  component: StatusCell,
  parameters: { layout: 'centered' },
  args: { tone: 'positive', children: 'High' },
} satisfies Meta<typeof StatusCell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no status has been recorded for the row. */
export const EmptyNoStatus: Story = {
  args: { tone: 'neutral', children: '—' },
};

/** Error: the row is in a failed state. */
export const ErrorFailed: Story = {
  args: { tone: 'negative', children: 'Failed' },
};

/** Long content: a status label wider than the column. */
export const LongContentLabel: Story = {
  args: {
    tone: 'attention',
    children: 'Awaiting review from the distribution team',
  },
  render: args => (
    <Frame>
      <StatusCell {...args} />
    </Frame>
  ),
};

/** Right to left: the cell in an Arabic table. */
export const RtlOverflow: Story = {
  args: { tone: 'positive', children: 'نشط' },
  decorators: [
    function RtlFrame(Story) {
      return (
        <Frame rtl>
          <Story />
        </Frame>
      );
    },
  ],
};

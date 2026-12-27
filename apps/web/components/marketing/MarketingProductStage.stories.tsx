import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingProductStage } from './MarketingProductStage';

const meta = {
  title: 'Marketing/Primitives/MarketingProductStage',
  component: MarketingProductStage,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='public-container bg-base py-24 text-primary-token'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarketingProductStage>;

export default meta;
type Story = StoryObj<typeof meta>;

function StageRows({ count }: Readonly<{ count: number }>) {
  return (
    <ul className='flex list-none flex-col gap-3 p-0'>
      {Array.from({ length: count }, (_, index) => (
        <li
          key={index}
          className='flex items-center justify-between rounded-lg bg-surface-1 px-4 py-3 text-sm text-secondary-token'
        >
          <span>Release row {index + 1}</span>
          <span className='font-mono text-tertiary-token'>
            jov.ie/night-drive
          </span>
        </li>
      ))}
    </ul>
  );
}

export const Crop: Story = {
  args: {
    testId: 'stage-crop',
    fit: 'crop',
    children: <StageRows count={14} />,
  },
};

export const Contain: Story = {
  args: {
    testId: 'stage-contain',
    fit: 'contain',
    children: (
      <div className='mx-auto w-full max-w-sm rounded-4xl border border-white/10 bg-surface-1 p-6 text-center'>
        <p className='text-lg font-semibold'>Night Drive</p>
        <p className='text-sm text-tertiary-token'>Tim White</p>
      </div>
    ),
  },
};

/** A full app screen that brings its own frame: edge to edge, no padding. */
export const Screen: Story = {
  args: {
    testId: 'stage-screen',
    fit: 'screen',
    children: <StageRows count={10} />,
  },
};

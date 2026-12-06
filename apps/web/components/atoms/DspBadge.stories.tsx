import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ProviderKey } from '@/lib/discography/types';
import { DspBadge, DspBadgeStack } from './DspBadge';

const MANY: readonly ProviderKey[] = [
  'spotify',
  'apple_music',
  'deezer',
  'tidal',
  'amazon_music',
  'youtube_music',
  'soundcloud',
  'bandcamp',
  'beatport',
  'pandora',
  'audiomack',
  'qobuz',
  'anghami',
  'boomplay',
  'iheartradio',
  'napster',
  'netease',
  'qq_music',
  'kkbox',
  'joox',
];

const meta = {
  title: 'Atoms/DspBadge',
  component: DspBadgeStack,
  parameters: { layout: 'centered' },
  args: { providers: ['spotify', 'apple_music', 'deezer'] },
} satisfies Meta<typeof DspBadgeStack>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Single: Story = {
  render: () => (
    <div className='flex flex-col items-start gap-3'>
      <DspBadge provider='spotify' />
      <DspBadge provider='apple_music' />
      <DspBadge provider='deezer' />
      <DspBadge provider='tidal' disabled />
    </div>
  ),
};

export const Stacked: Story = {};

export const StackedWithOverflow: Story = {
  args: { providers: MANY },
};

export const AllCounts: Story = {
  render: () => (
    <div className='flex flex-col items-start gap-3'>
      {[1, 2, 3, 4, 8, MANY.length].map(count => (
        <DspBadgeStack key={count} providers={MANY.slice(0, count)} />
      ))}
    </div>
  ),
};

export const TableRow: Story = {
  render: () => (
    <div className='flex w-xl items-center gap-6 rounded-lg border border-subtle bg-surface-0 px-4 py-2.5 text-sm text-primary-token'>
      <span className='min-w-0 flex-1 truncate'>Seaside Heights</span>
      <span className='text-xs text-tertiary-token tabular-nums'>Mar 14</span>
      <DspBadgeStack providers={MANY} />
    </div>
  ),
};

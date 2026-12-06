import { LineChart } from '@jovie/ui/charts/line-chart';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MoneyTrendChart } from '@/app/app/money/MoneyTrendChart';
import { ReleaseClicksSparkline } from '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ReleaseClicksSparkline';
import { ContentChartSkeleton } from '@/components/molecules/ContentChartState';

const meta = {
  title: 'UI/Charts/Consumers',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const clicks = [14, 21, 18, 34, 29, 41, 49];
const changes = [96, -22, 83, -18, 134, 60, 150];

export const ChartStates: Story = {
  render: () => {
    const today = Date.now();
    const points = changes.map((netCashFlow, index) => ({
      date: new Date(today - (changes.length - 1 - index) * 86_400_000)
        .toISOString()
        .slice(0, 10),
      income: netCashFlow + 150,
      personalExpenses: 125 - 10 * index,
      creatorExpenses: 25 + 10 * index,
      netCashFlow,
      cashBalance: 550 + 45 * index + netCashFlow,
    }));

    return (
      <main className='mx-auto grid max-w-2xl gap-6 p-4 text-primary-token'>
        <section aria-labelledby='money-chart-heading'>
          <h2 id='money-chart-heading' className='mb-2 text-sm font-medium'>
            Money trend
          </h2>
          <MoneyTrendChart points={points} />
        </section>
        <section className='flex items-center justify-between'>
          <h2 className='text-sm font-medium'>Release clicks</h2>
          <ReleaseClicksSparkline series={clicks} />
        </section>
        <section aria-labelledby='area-chart-heading'>
          <h2 id='area-chart-heading' className='mb-2 text-sm font-medium'>
            Daily clicks with a missing observation
          </h2>
          <div className='h-28'>
            <LineChart
              form='area'
              label='Daily clicks'
              series={[
                {
                  id: 'clicks',
                  values: [14, 21, null, 34, 29],
                  metric: 'clicks',
                },
              ]}
            />
          </div>
        </section>
        <ContentChartSkeleton heightClassName='h-28' />
      </main>
    );
  },
};

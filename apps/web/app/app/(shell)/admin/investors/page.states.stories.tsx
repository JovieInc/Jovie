import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CostsTable } from '../costs/CostsTable';
import {
  InvestorTable,
  InvestorTableBody,
  InvestorTableCell,
  InvestorTableHead,
  InvestorTableHeaderCell,
  InvestorTableHeaderRow,
  InvestorTableRow,
  InvestorTableSkeleton,
} from './_components/InvestorTablePrimitives';

const meta = {
  title: 'Admin/Tables/Investor pipeline and costs',
  parameters: { layout: 'padded' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta> & { render: () => React.ReactElement };

/** Exercise the admin rows without a database or authenticated session. */
export const PipelineAndCosts: Story = {
  render: () => (
    <div className='flex flex-col gap-4'>
      <InvestorTable>
        <InvestorTableHead>
          <InvestorTableHeaderRow>
            <InvestorTableHeaderCell>Investor</InvestorTableHeaderCell>
            <InvestorTableHeaderCell>Stage</InvestorTableHeaderCell>
          </InvestorTableHeaderRow>
        </InvestorTableHead>
        <InvestorTableBody>
          {['Elm Grove Fund', 'Blue Hill Partners'].map(name => (
            <InvestorTableRow key={name}>
              <InvestorTableCell>{name}</InvestorTableCell>
              <InvestorTableCell>Introduced</InvestorTableCell>
            </InvestorTableRow>
          ))}
        </InvestorTableBody>
      </InvestorTable>
      <InvestorTableSkeleton />
      <CostsTable
        lastRefreshedLabel='Today'
        items={['Storage', 'Delivery'].map((label, index) => ({
          label,
          monthlyUsd: 20,
          observed30dUsd: 10 + index,
          period: 'monthly',
          notes: 'Media library',
          lastUpdatedLabel: 'Today',
        }))}
      />
    </div>
  ),
};

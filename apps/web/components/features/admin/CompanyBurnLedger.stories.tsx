import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CompanyBurnLedger } from '@/app/app/(shell)/admin/costs/CompanyBurnLedger';
import { decodeCompanyBurn } from '@/lib/ovie/cost-ledger/company-burn';

const ledger = decodeCompanyBurn(
  {
    lines: [
      {
        id: 'example-subscription',
        vendor: 'Example subscription',
        kind: 'subscription',
        funding: 'cash',
        monthlyCents: null,
        source: 'billing-email',
        lastReadAt: '2026-07-10T00:00:00Z',
        lastChargeStatus: 'paid',
        evidenceState: 'observed',
      },
      {
        id: 'example-usage',
        vendor: 'Example metered service',
        kind: 'metered',
        funding: 'credit',
        monthlyCents: null,
        source: 'vendor-billing-api',
        lastReadAt: '2026-07-06T00:00:00Z',
        lastChargeStatus: 'declined',
        unreadableReason: 'Sample source could not be read',
        evidenceState: 'observed',
      },
    ],
  },
  new Date('2026-07-10T12:00:00Z')
);

const meta = {
  title: 'Admin/Costs/Company Burn Ledger',
  component: CompanyBurnLedger,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof CompanyBurnLedger>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithAlerts: Story = { args: { ledger } };
export const AwaitingReadings: Story = { args: { ledger: null } };

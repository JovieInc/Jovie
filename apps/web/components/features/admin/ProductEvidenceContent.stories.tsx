import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { APP_ROUTES } from '@/constants/routes';
import { CAPABILITY_EVIDENCE_FIXTURE } from '@/lib/admin/capability-evidence-fixtures';
import { ProductEvidenceContent } from './ProductEvidenceContent';

const meta = {
  title: 'Admin/Product Evidence Content',
  component: ProductEvidenceContent,
  parameters: {
    layout: 'padded',
    nextjs: { navigation: { pathname: APP_ROUTES.ADMIN_PRODUCT } },
  },
  args: { capabilityEvidence: CAPABILITY_EVIDENCE_FIXTURE },
} satisfies Meta<typeof ProductEvidenceContent>;

export default meta;

export const Observed: StoryObj<typeof meta> = {};

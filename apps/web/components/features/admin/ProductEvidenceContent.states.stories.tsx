import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { CAPABILITY_EVIDENCE_FIXTURE } from '@/lib/admin/capability-evidence-fixtures';
import { ProductEvidenceContent } from './ProductEvidenceContent';

/**
 * State coverage for the capability evidence view; the observed look lives in
 * ProductEvidenceContent.stories.tsx.
 */
const meta = {
  title: 'Admin/Product Evidence Content States',
  component: ProductEvidenceContent,
  parameters: { layout: 'padded' },
  args: { capabilityEvidence: CAPABILITY_EVIDENCE_FIXTURE },
} satisfies Meta<typeof ProductEvidenceContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: nothing certified, deployed or observed yet — unknown, not shipped. */
export const EmptyNoEvidence: Story = {
  args: {
    capabilityEvidence: {
      ...CAPABILITY_EVIDENCE_FIXTURE,
      certification: null,
      deployment: {
        commitSha: null,
        version: null,
        environment: null,
        deploymentId: null,
      },
      rollout: { gate: null, configuredPercent: null },
      clientSha: null,
      exposure: {
        measured: false,
        count: null,
        latestAt: null,
        stale: false,
        windowDays: 7,
        population: 'no authoritative exposure source',
        error: 'not instrumented',
      },
      outcome: {
        measured: false,
        count: null,
        latestAt: null,
        stale: false,
        windowDays: 7,
        population: 'no authoritative outcome source',
        error: 'not instrumented',
      },
    },
  },
  play: async () => {
    await expect(screen.getAllByText(/unknown/i).length).toBeGreaterThan(0);
  },
};

/** Long content: long capability and population copy wraps in every section. */
export const LongContent: Story = {
  args: {
    capabilityEvidence: {
      ...CAPABILITY_EVIDENCE_FIXTURE,
      title:
        'Public profile pages with the contact block, release grid, share card and every outbound link target',
      goldenPath:
        'A visitor opens a public profile from a shared link, scrolls the whole release grid, opens one release and taps an outbound streaming link.',
      exposure: {
        ...CAPABILITY_EVIDENCE_FIXTURE.exposure,
        population:
          'public claimed profiles owned by non-internal accounts, excluding preview deployments and bot-filtered traffic',
      },
    },
  },
  play: async () => {
    await expect(screen.getByText(/contact block, release grid/)).toBeVisible();
  },
};

/** RTL overflow: Arabic chrome keeps the lifecycle pipeline readable. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    capabilityEvidence: {
      ...CAPABILITY_EVIDENCE_FIXTURE,
      title: 'صفحات الملف الشخصي العامة',
      goldenPath: 'يفتح الزائر ملفًا شخصيًا عامًا ثم ينقر على رابط.',
    },
  },
  play: async () => {
    await expect(screen.getByText('صفحات الملف الشخصي العامة')).toBeVisible();
  },
};

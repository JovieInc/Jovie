import '@/styles/system-b-app.css';
import { TooltipProvider } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect } from 'react';
import { expect, screen } from 'storybook/test';
import {
  fixturePacket,
  fixtureReceipt,
  fixtureRow,
} from '@/lib/ovie/certifications/fixtures';
import { CertificationWalkthrough } from './CertificationWalkthrough';

/**
 * State coverage for the certification walkthrough; the default look lives in
 * CertificationWalkthrough.stories.tsx. The walkthrough portals its Radix
 * dialog to the body, so the RTL story sets the document direction.
 */
function withBodyDirection() {
  return function BodyDirectionDecorator(Story: () => ReactNode) {
    useEffect(() => {
      const { dir, lang } = document.body;
      document.body.dir = 'rtl';
      document.body.lang = 'ar';
      return () => {
        document.body.dir = dir;
        document.body.lang = lang;
      };
    }, []);
    return <Story />;
  };
}

const imageRow = (subjectId: string, href: string) =>
  fixtureRow(subjectId, {
    packet: fixturePacket(subjectId, {
      visualProof: [
        fixtureReceipt('visual_proof', `${subjectId}-visual`, 'passed', href),
      ],
    }),
  });

const meta = {
  title: 'Features/Admin/Certifications/CertificationWalkthrough States',
  component: CertificationWalkthrough,
  parameters: {
    layout: 'fullscreen',
    viewport: { defaultViewport: 'desktop' },
  },
  decorators: [
    Story => (
      <TooltipProvider>
        <div className='min-h-180 bg-(--app-shell-content-surface) text-primary-token'>
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
  args: {
    row: imageRow(
      'signup-golden-path',
      '/product-screenshots/profile-state-capture.png'
    ),
    open: true,
    onOpenChange: () => undefined,
    onDecide: async () => true,
    pendingDecision: null,
  },
} satisfies Meta<typeof CertificationWalkthrough>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no row selected, so there is nothing to review or certify. */
export const EmptyNoSubject: Story = {
  args: { row: null },
  play: async () => {
    await expect(
      screen.getByText('No review evidence is available.')
    ).toBeVisible();
  },
};

/** Loading: the proof media is still arriving when the review opens. */
export const LoadingProof: Story = {
  args: {
    row: imageRow('loading-proof', '/product-screenshots/proof-pending.png'),
  },
  play: async () => {
    await expect(screen.getByText('Loading proof…')).toBeVisible();
  },
};

/** Error: unreachable proof leaves certification unavailable, not silent. */
export const ErrorProofUnavailable: Story = {
  args: {
    row: imageRow('missing-proof', '/product-screenshots/proof-missing.png'),
  },
  play: async () => {
    await expect(await screen.findByText(/Proof could not load/)).toBeVisible();
  },
};

/** Long content: a long subject and digest truncate without pushing actions. */
export const LongContent: Story = {
  args: {
    row: fixtureRow('long-subject', {
      surface:
        'Golden Path · profile claim, avatar upload, contact block and share card in one pass',
      packet: fixturePacket('long-subject', {
        visualProof: [
          fixtureReceipt(
            'visual_proof',
            'long-subject-visual',
            'passed',
            '/product-screenshots/profile-state-capture.png'
          ),
        ],
      }),
    }),
  },
  play: async () => {
    await expect(
      screen.getByText(/profile claim, avatar upload/)
    ).toBeVisible();
  },
};

/** RTL overflow: Arabic chrome keeps the review steps readable. */
export const RtlOverflow: Story = {
  decorators: [withBodyDirection()],
  play: async () => {
    await expect(screen.getByTestId('walkthrough-dictate')).toBeVisible();
  },
};

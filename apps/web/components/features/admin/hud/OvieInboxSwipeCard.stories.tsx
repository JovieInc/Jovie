import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { OvieInboxSwipeCard } from './OvieInboxSwipeCard';

const item: OvieInboxCase = {
  contract: 'jovie.interaction-case/v1',
  id: 'summer:reply',
  kind: 'spend',
  source: { system: 'summer', id: 'reply', revision: null },
  title: 'Send this reply to the customer?',
  body: 'Hi Sam, thanks for writing in.',
  recommendation: 'Send this exact reply to the original sender.',
  owner: 'founder',
  state: 'needs_you',
  priority: 1,
  createdAt: '2026-10-02T00:00:00Z',
  nextAction: 'Review',
  waitingUntil: null,
  decisionDefault: {
    contract: 'jovie.decision-default/v1',
    decision: 'reject',
    summary: 'Keep the draft unsent.',
    deadline: '2026-10-03T00:00:00Z',
    declared: true,
  },
  confidence: null,
  evidence: [],
  decisionTarget: { kind: 'summer', id: 'reply' },
  customerVoiceReplyEdit: {
    cardId: 'sc_reply',
    draftBody: 'Hi Sam, thanks for writing in.',
  },
};

const meta = {
  title: 'Features/Admin/Hud/OvieInboxSwipeCard',
  component: OvieInboxSwipeCard,
  parameters: { layout: 'padded', backgrounds: { default: 'dark' } },
  decorators: [
    Story => (
      <ContentSurfaceCard className='max-w-xl'>
        <div className='p-4'>
          <Story />
        </div>
      </ContentSurfaceCard>
    ),
  ],
  args: {
    item,
    now: Date.parse('2026-10-02T12:00:00Z'),
    notes: '',
    setNotes: fn(),
    decisionNoteId: 'ovie-reply-notes',
    designDecision: false,
    busy: false,
    showQueue: false,
    status: { kind: 'pending' },
    onApprove: fn(),
    onReject: fn(),
    onSaved: fn(),
  },
} satisfies Meta<typeof OvieInboxSwipeCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PendingReplyDraft: Story = {};

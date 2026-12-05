import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  extractPersistableToolCalls,
  hydratePersistedMessageParts,
} from '@/components/jovie/message-parts';
import { ToolPartsRenderer } from '@/components/jovie/tool-ui';
import type { MessagePart } from '@/components/jovie/types';
import {
  capPersistedToolOutput,
  PERSISTED_TOOL_OUTPUT_MAX_BYTES,
} from '@/lib/chat/tool-events';
import {
  opsCardFromToolOutput,
  type SummerOpsCard,
  summerOpsCardSchema,
} from '@/lib/ovie/ops-card';
import { buildRevenueChartCard } from '@/lib/ovie/summer-chart-cards';
import { ChatOpsDataCard } from './ChatOpsDataCard';

const card: SummerOpsCard = {
  schema: 'summer.ops-card.v1',
  kind: 'shipping',
  title: 'Shipping lanes',
  state: 'fresh',
  observedAt: '2026-09-27T09:00:00.000Z',
  source: 'ubuntu-operational-truth',
  facts: [
    { label: 'Merge queue', value: '3' },
    { label: 'Running tasks', value: '2' },
    { label: 'Blocked', value: 'Not measured' },
  ],
  series: {
    label: 'Live counts',
    points: [
      { label: 'Queued', value: 3 },
      { label: 'Running', value: 2 },
    ],
  },
};

describe('ChatOpsDataCard', () => {
  it('renders title, state pill, facts, and chart', () => {
    render(<ChatOpsDataCard card={card} />);
    const root = screen.getByTestId('chat-ops-data-card');
    expect(root).toHaveAttribute('data-card-kind', 'shipping');
    expect(root).toHaveAttribute('data-card-state', 'fresh');
    expect(screen.getByText('Shipping lanes')).toBeInTheDocument();
    expect(screen.getByTestId('chat-ops-data-card-state')).toHaveTextContent(
      'Live'
    );
    expect(screen.getByText('Merge queue')).toBeInTheDocument();
    const facts = screen.getByTestId('chat-ops-data-card-facts');
    expect(facts).toHaveTextContent('3');
    expect(facts).toHaveTextContent('Not measured');
    const chart = screen.getByTestId('chat-ops-data-card-chart');
    expect(chart).toHaveTextContent('Live counts');
    const series = within(chart).getByRole('list', { name: /Live counts/ });
    expect(within(series).getAllByRole('listitem')).toHaveLength(2);
    expect(chart).toHaveTextContent('Queued');
    expect(chart).toHaveTextContent('Running');
  });

  it('renders without a series and shows the observation timestamp', () => {
    render(
      <ChatOpsDataCard
        card={{ ...card, series: null }}
        summary='Shipping read complete.'
      />
    );
    expect(
      screen.queryByTestId('chat-ops-data-card-chart')
    ).not.toBeInTheDocument();
    expect(screen.getByText('Shipping read complete.')).toBeInTheDocument();
    expect(screen.getByText(/Observed/)).toBeInTheDocument();
    expect(screen.getByText(/ubuntu-operational-truth/)).toBeInTheDocument();
  });
});

describe('ChatOpsDataCard kind label casing', () => {
  it('renders the kind label in sentence case without forcing uppercase', () => {
    render(<ChatOpsDataCard card={{ ...card, kind: 'shipping' }} />);
    const label = screen.getByText('Shipping');
    expect(label.className).not.toContain('uppercase');
  });
});

describe('funnel replies in chat', () => {
  it('renders a streamed tool card with its evidence-backed bottleneck', async () => {
    render(
      <ToolPartsRenderer
        variant='chat'
        parts={[
          {
            type: 'dynamic-tool',
            toolName: 'showFunnel',
            toolCallId: 'funnel-1',
            state: 'output-available',
            input: {},
            output: {
              success: true,
              card: {
                ...card,
                kind: 'funnel',
                title: 'Golden Path',
                facts: [],
                series: null,
                funnel: {
                  title: 'Golden Path',
                  bottleneckId: 'profile',
                  stages: [
                    {
                      id: 'profile',
                      label: 'Public profile',
                      status: 'failed',
                    },
                    {
                      id: 'signup',
                      label: 'Signup and sign-in',
                      status: 'verified',
                    },
                  ],
                },
              },
            },
          },
        ]}
      />
    );

    expect(await screen.findByText('Failed · Bottleneck')).toBeVisible();
    expect(screen.getByText('Verified')).toBeVisible();
  });
});

const now = new Date('2026-11-28T18:00:00.000Z');

const revenue = buildRevenueChartCard(
  {
    isAvailable: true,
    mrrUsd: 2500,
    mrrUsd30dAgo: 1250,
    mrrUsd7dAgo: 2500,
    activeSubscribers: 2,
  },
  now
);

const growth: SummerOpsCard = summerOpsCardSchema.parse({
  schema: 'summer.ops-card.v1',
  kind: 'growth',
  title: 'Activation this week',
  state: 'fresh',
  observedAt: now.toISOString(),
  source: 'Jovie database',
  hero: {
    label: 'Activated artists',
    value: '14',
    tone: 'good',
    target: 'Target 20',
    delta: { value: '+4', direction: 'up', basis: 'vs last week' },
  },
  facts: [
    { label: 'Activated artists', value: '14' },
    {
      label: 'Churned',
      value: '3',
      tone: 'warn',
      was: '1',
      delta: {
        value: '+2',
        direction: 'up',
        polarity: 'lower-is-better',
      },
    },
    { label: 'Time to first post', value: 'Not measured' },
  ],
});

function toolPart(card: SummerOpsCard): MessagePart {
  return {
    type: 'dynamic-tool',
    toolName: 'summerMetrics',
    toolCallId: 'metrics-1',
    state: 'output-available',
    input: {},
    output: { success: true, card },
  } as MessagePart;
}

describe('ChatOpsDataCard editorial layout', () => {
  it('sets the hero number large with its change and basis', () => {
    render(<ChatOpsDataCard card={revenue} />);
    const hero = screen.getByTestId('chat-ops-data-card-hero');
    expect(within(hero).getByText('$2,500')).toHaveAttribute(
      'data-measured',
      'true'
    );
    expect(hero).toHaveTextContent('vs 30 days ago');
    expect(hero).toHaveTextContent('Was $1,250');
    const delta = screen.getByTestId('chat-ops-data-card-hero-delta');
    expect(delta).toHaveTextContent('+100%');
    expect(delta.className).toContain('text-success-text');
  });

  it('never shows the hero number twice', () => {
    render(<ChatOpsDataCard card={revenue} />);
    const facts = screen.getByTestId('chat-ops-data-card-facts');
    expect(within(facts).queryByText('MRR')).not.toBeInTheDocument();
    expect(within(facts).getByText('Paying')).toBeInTheDocument();
  });

  it('colors a change by whether it is good news, not by direction', () => {
    render(<ChatOpsDataCard card={growth} />);
    const facts = screen.getByTestId('chat-ops-data-card-facts');
    const churnTile = within(facts)
      .getByText('Churned')
      .closest('[data-measured]') as HTMLElement;
    const churn = within(churnTile).getByTestId(
      'chat-ops-data-card-fact-delta'
    );
    expect(churn).toHaveTextContent('+2');
    expect(churn.className).toContain('text-error-text');
    expect(within(facts).getByText('Was 1')).toBeInTheDocument();
    expect(
      within(facts).getByRole('img', { name: 'Needs attention' })
    ).toBeInTheDocument();
  });

  it('shows an unmeasured tile quietly, never as a number', () => {
    render(<ChatOpsDataCard card={growth} />);
    const tile = screen
      .getByText('Time to first post')
      .closest('[data-measured]');
    expect(tile).toHaveAttribute('data-measured', 'false');
    expect(tile).toHaveTextContent('Not measured');
  });

  it('says when numbers are stale', () => {
    render(<ChatOpsDataCard card={{ ...revenue, state: 'stale' }} />);
    expect(screen.getByTestId('chat-ops-data-card-notice')).toHaveTextContent(
      'These numbers may be out of date.'
    );
  });

  it('draws no chart and no delta when the source could not be read', () => {
    const unavailable = buildRevenueChartCard(null, now);
    render(
      <ChatOpsDataCard
        card={{
          ...unavailable,
          series: { label: 'MRR', points: [{ label: 'Now', value: 0 }] },
        }}
      />
    );
    expect(screen.queryByTestId('chat-ops-data-card-chart')).toBeNull();
    expect(screen.queryByTestId('chat-ops-data-card-hero-delta')).toBeNull();
    expect(screen.getByTestId('chat-ops-data-card-hero')).toHaveTextContent(
      'Not measured'
    );
    expect(screen.getByTestId('chat-ops-data-card-notice')).toHaveTextContent(
      'nothing was measured'
    );
  });

  it('still renders a card written before hero and delta existed', () => {
    const legacy = summerOpsCardSchema.parse({
      schema: 'summer.ops-card.v1',
      kind: 'revenue',
      title: 'Revenue',
      state: 'fresh',
      observedAt: now.toISOString(),
      facts: [{ label: 'MRR', value: '$0' }],
      series: {
        label: 'MRR',
        unit: 'USD',
        points: [{ label: 'Now', value: 0 }],
      },
    });
    render(<ChatOpsDataCard card={legacy} />);
    expect(screen.queryByTestId('chat-ops-data-card-hero')).toBeNull();
    expect(screen.getByTestId('chat-ops-data-card-facts')).toHaveTextContent(
      '$0'
    );
    expect(
      screen.getByRole('list', { name: 'MRR: Now $0' })
    ).toBeInTheDocument();
  });
});

describe('ChatOpsDataCard live to reopened', () => {
  it('renders the same card after the chat is saved and reopened', () => {
    const live = render(
      <ToolPartsRenderer variant='chat' parts={[toolPart(growth)]} />
    );
    const liveHtml = live.getByTestId('chat-ops-data-card').outerHTML;
    live.unmount();

    const stored = JSON.parse(
      JSON.stringify(extractPersistableToolCalls([toolPart(growth)]))
    );
    const reopened = hydratePersistedMessageParts('', stored);
    render(<ToolPartsRenderer variant='chat' parts={reopened} />);
    expect(screen.getByTestId('chat-ops-data-card').outerHTML).toBe(liveHtml);
  });

  it('keeps the card on reopen when the rest of a big output is cut', () => {
    const output = {
      success: true,
      message: 'Here is activation.',
      raw: 'r'.repeat(PERSISTED_TOOL_OUTPUT_MAX_BYTES),
      card: growth,
    };
    const capped = capPersistedToolOutput(output);
    expect(capped).toMatchObject({ truncated: true });
    expect(opsCardFromToolOutput(capped)).toEqual(growth);
  });

  it('drops a card too big to store whole rather than half of it', () => {
    const huge = summerOpsCardSchema.parse({
      ...growth,
      facts: Array.from({ length: 24 }, (_, index) => ({
        label: `Metric ${index} ${'l'.repeat(60)}`,
        value: 'v'.repeat(160),
        detail: 'd'.repeat(200),
        was: 'w'.repeat(80),
        target: 't'.repeat(80),
        delta: { value: '+1', direction: 'up', basis: 'b'.repeat(80) },
      })),
      series: {
        label: 'Series',
        points: Array.from({ length: 48 }, (_, index) => ({
          label: `Point ${index} ${'p'.repeat(60)}`,
          value: index,
        })),
      },
    });
    const capped = capPersistedToolOutput({ success: true, card: huge });
    expect(capped).toMatchObject({ truncated: true });
    expect(opsCardFromToolOutput(capped)).toBeNull();
  });
});

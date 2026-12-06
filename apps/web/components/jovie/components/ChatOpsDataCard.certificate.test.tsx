import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SummerOpsCard } from '@/lib/ovie/ops-card';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatOpsDataCard } from './ChatOpsDataCard';

const card: SummerOpsCard = {
  schema: 'summer.ops-card.v1',
  kind: 'shipping',
  title: 'Shipping lanes',
  state: 'fresh',
  observedAt: '2026-09-27T09:00:00.000Z',
  source: 'ops',
  facts: [{ label: 'Merge queue', value: '3' }],
  series: {
    label: 'Live counts',
    points: [
      { label: 'Queued', value: 3 },
      { label: 'Running', value: 2 },
    ],
  },
};

describe('ChatOpsDataCard certificate', () => {
  it('shows facts and the chart with a sentence-case kind label', async () => {
    const { container } = render(<ChatOpsDataCard card={card} />);

    const kind = screen.getByText('Shipping');
    expect(kind.className).not.toContain('uppercase');
    expect(screen.getByText('Merge queue')).toBeInTheDocument();
    expect(screen.getByTestId('chat-ops-data-card-chart')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows a degraded card without facts or a series', async () => {
    const { container } = render(
      <ChatOpsDataCard
        card={{
          ...card,
          state: 'degraded',
          facts: [],
          series: null,
          observedAt: null,
        }}
        summary='Read incomplete.'
      />
    );

    expect(screen.getByText('Degraded')).toBeInTheDocument();
    expect(screen.getByText('Read incomplete.')).toBeInTheDocument();
    expect(
      screen.getByText(/Observation time unavailable/)
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows a hero, tone dots and a change without a11y problems', async () => {
    const { container } = render(
      <ChatOpsDataCard
        card={{
          ...card,
          kind: 'growth',
          title: 'Activation this week',
          hero: {
            label: 'Activated artists',
            value: '14',
            tone: 'good',
            delta: {
              value: '+4',
              direction: 'up',
              polarity: 'higher-is-better',
              basis: 'vs last week',
            },
          },
          facts: [
            {
              label: 'Churned',
              value: '1',
              tone: 'good',
              was: '3',
              delta: {
                value: '−2',
                direction: 'down',
                polarity: 'lower-is-better',
              },
            },
          ],
        }}
      />
    );

    expect(screen.getByText('Growth')).toBeInTheDocument();
    expect(screen.getByTestId('chat-ops-data-card-hero')).toHaveTextContent(
      '14'
    );
    await expectNoA11yViolations(container);
  });
});

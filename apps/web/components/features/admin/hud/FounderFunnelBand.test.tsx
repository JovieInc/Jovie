import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { Suspense, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { GrowthFounderFunnel } from '@/app/app/(shell)/admin/growth/GrowthFounderFunnel';
import type {
  FounderFunnelData,
  FounderFunnelStageRows,
  FounderFunnelTimeRange,
} from '@/lib/admin/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  FounderFunnelBand,
  founderFunnelScopeLabel,
  founderFunnelStageFooter,
} from './FounderFunnelBand';
import { FounderFunnelDrilldown } from './FounderFunnelDrilldown';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const funnel: FounderFunnelData = {
  timeRange: '30d',
  biggestDropOffKey: 'accounts_created',
  errors: [],
  definitionVersion: 'founder-funnel.v2',
  stages: [
    {
      key: 'onboarding_chats',
      label: 'Onboarding chats',
      description: 'Started onboarding',
      count: 100,
      conversionRate: null,
      dropOff: null,
      identifiable: false,
      drillDownHref: null,
    },
    {
      key: 'accounts_created',
      label: 'Accounts created',
      description: 'Created an account',
      count: 40,
      conversionRate: 0.4,
      dropOff: 60,
      identifiable: true,
      drillDownHref:
        '/app/ov/growth?view=leads&funnelStage=accounts_created&funnelRange=30d',
    },
  ],
};

const initialParams =
  'view=leads&q=Ada&funnelStage=accounts_created&funnelRange=7d&tag=a&tag=b';

function ServerCohort({
  range,
  ready,
  params,
}: {
  range: FounderFunnelTimeRange;
  ready: { current: boolean; promise: Promise<void> };
  params: string;
}) {
  if (range === '30d' && !ready.current) throw ready.promise;
  const count = range === '7d' ? 7 : 30;
  const data: FounderFunnelData = {
    ...funnel,
    timeRange: range,
    stages: [{ ...funnel.stages[1], count }],
  };
  const rows: FounderFunnelStageRows = {
    stage: 'accounts_created',
    stageLabel: 'Accounts created',
    stageDescription: 'Created an account',
    timeRange: range,
    total: count,
    rows: [
      {
        id: range,
        displayName: `${range} customer`,
        email: null,
        enteredAt: null,
      },
    ],
    errors: [],
    limit: 100,
    definitionVersion: 'founder-funnel.v2',
  };
  return (
    <>
      <GrowthFounderFunnel initialFunnel={data} urlSearchParams={params} />
      <FounderFunnelDrilldown result={rows} urlSearchParams={params} />
    </>
  );
}

function RangeNavigationFixture({
  ready,
  onUrlUpdate,
}: {
  ready: { current: boolean; promise: Promise<void> };
  onUrlUpdate: (event: {
    searchParams: URLSearchParams;
    options: unknown;
  }) => void;
}) {
  const [params, setParams] = useState(initialParams);
  return (
    <NuqsTestingAdapter
      searchParams={initialParams}
      hasMemory
      onUrlUpdate={event => {
        onUrlUpdate(event);
        setParams(event.searchParams.toString());
      }}
    >
      <Suspense fallback={<div>Replacing cohort</div>}>
        <ServerCohort
          range={
            (new URLSearchParams(params).get('funnelRange') ??
              '30d') as FounderFunnelTimeRange
          }
          ready={ready}
          params={params}
        />
      </Suspense>
    </NuqsTestingAdapter>
  );
}

describe('FounderFunnelBand', () => {
  it('links identifiable funnel stages to their entity drill-down', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <FounderFunnelBand initialFunnel={funnel} />
      </QueryClientProvider>
    );

    expect(
      screen.getByRole('link', {
        name: /^Accounts created 40 .*; inspect underlying entities$/,
      })
    ).toHaveAttribute(
      'href',
      '/app/ov/growth?view=leads&funnelStage=accounts_created&funnelRange=30d'
    );
  });

  it('does not link anonymous aggregate-only stages', () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <FounderFunnelBand initialFunnel={funnel} />
      </QueryClientProvider>
    );

    expect(
      screen.queryByRole('link', { name: /Onboarding chats/ })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Anonymous · aggregate only')).toBeInTheDocument();
  });
  it('changes an open drill-down and aggregate together while preserving the displayed cohort and focus', async () => {
    let release!: () => void;
    const ready = {
      current: false,
      promise: new Promise<void>(resolve => {
        release = resolve;
      }),
    };
    const onUrlUpdate = vi.fn();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={client}>
        <RangeNavigationFixture ready={ready} onUrlUpdate={onUrlUpdate} />
      </QueryClientProvider>
    );
    const group = screen.getByRole('radiogroup', { name: 'Funnel Time Range' });
    const currentRange = screen.getByRole('radio', {
      name: '7d',
      checked: true,
    });
    const nextRange = screen.getByRole('radio', { name: '30d' });
    expect(group).toContainElement(currentRange);
    expect(nextRange).not.toHaveAttribute('aria-controls');
    currentRange.focus();
    await user.keyboard('{ArrowRight>}');
    await waitFor(() => expect(nextRange).toHaveFocus());
    await user.keyboard('{/ArrowRight}');
    await waitFor(() => expect(onUrlUpdate).toHaveBeenCalledOnce());
    const event = onUrlUpdate.mock.calls[0][0];
    expect(event.options).toMatchObject({
      shallow: false,
      history: 'push',
      scroll: false,
    });
    expect(event.searchParams.get('funnelRange')).toBe('30d');
    expect(event.searchParams.get('funnelStage')).toBe('accounts_created');
    expect(event.searchParams.get('q')).toBe('Ada');
    expect(event.searchParams.getAll('tag')).toEqual(['a', 'b']);
    expect(screen.getByRole('radio', { name: '7d' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(nextRange).toHaveFocus();
    expect(screen.getByText('7d customer')).toBeInTheDocument();
    expect(screen.getByText('Updating funnel range…')).toBeInTheDocument();
    const oldLink = screen.getByRole('link', {
      name: /^Accounts created 7 .*; inspect underlying entities$/,
    });
    expect(
      new URL(oldLink.getAttribute('href')!, 'https://jov.ie').searchParams.get(
        'funnelRange'
      )
    ).toBe('7d');
    expect(oldLink.closest('ul')?.parentElement).toHaveClass('min-h-20');
    await act(async () => {
      ready.current = true;
      release();
      await ready.promise;
    });
    expect(screen.getByRole('radio', { name: '30d' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(nextRange).toHaveFocus();
    expect(screen.getByText('30d customer')).toBeInTheDocument();
    expect(screen.queryByText('7d customer')).not.toBeInTheDocument();
    const stage = screen.getByRole('link', {
      name: /^Accounts created 30 .*; inspect underlying entities$/,
    });
    const href = new URL(stage.getAttribute('href')!, 'https://jov.ie')
      .searchParams;
    expect(href.get('funnelRange')).toBe('30d');
    expect(href.get('q')).toBe('Ada');
    expect(href.getAll('tag')).toEqual(['a', 'b']);
    const back = new URL(
      screen
        .getByRole('link', { name: 'Clear drill-down' })
        .getAttribute('href')!,
      'https://jov.ie'
    ).searchParams;
    expect(back.has('funnelStage')).toBe(false);
    expect(back.get('funnelRange')).toBe('30d');
    expect(back.get('q')).toBe('Ada');
    expect(back.getAll('tag')).toEqual(['a', 'b']);
    client.clear();
  });
});

describe('FounderFunnelBand accessibility', () => {
  it('has no accessibility violations with linked and anonymous stages', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={client}>
        <FounderFunnelBand initialFunnel={funnel} />
      </QueryClientProvider>
    );

    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations for an empty funnel and a failed one', async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const empty = {
      ...funnel,
      stages: funnel.stages.map(item => ({ ...item, count: 0 })),
    };
    const first = render(
      <QueryClientProvider client={client}>
        <FounderFunnelBand initialFunnel={empty} />
      </QueryClientProvider>
    );
    await expectNoA11yViolations(first.container);
    first.unmount();

    const second = render(
      <QueryClientProvider client={client}>
        <FounderFunnelBand
          initialFunnel={{ ...funnel, errors: ['Timed out'] }}
        />
      </QueryClientProvider>
    );
    await expectNoA11yViolations(second.container);
  });
});

describe('FounderFunnelBand honest labels', () => {
  const zeroTail: FounderFunnelData = {
    ...funnel,
    biggestDropOffKey: 'profile_claimed',
    stages: [
      ...funnel.stages,
      {
        key: 'profile_claimed',
        label: 'Profile claimed',
        description: 'Claimed',
        count: 0,
        conversionRate: 0,
        dropOff: 40,
        identifiable: true,
        drillDownHref: null,
      },
      {
        key: 'onboarding_complete',
        label: 'Onboarding complete',
        description: 'Onboarded',
        count: 0,
        conversionRate: null,
        dropOff: null,
        identifiable: true,
        drillDownHref: null,
      },
      {
        key: 'paid',
        label: 'Paid',
        description: 'Paid',
        count: 0,
        conversionRate: null,
        dropOff: null,
        identifiable: true,
        drillDownHref: null,
      },
    ],
  };

  it('labels only the first stage as top of funnel', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <FounderFunnelBand initialFunnel={zeroTail} />
      </QueryClientProvider>
    );

    expect(screen.getAllByText('Top of funnel')).toHaveLength(1);
    expect(
      screen.getByTestId('founder-funnel-stage-onboarding_chats')
    ).toHaveTextContent('Top of funnel');
    for (const key of ['onboarding_complete', 'paid']) {
      expect(
        screen.getByTestId(`founder-funnel-stage-${key}`)
      ).toHaveTextContent('No entrants from previous step');
    }
    expect(screen.getByTestId('founder-funnel-scope')).toHaveTextContent(
      'Cohort entered in last 30d · accounts excl. internal/test'
    );
  });

  it('describes every range window and the excluded population', () => {
    expect(founderFunnelScopeLabel('7d')).toMatch(
      /^Cohort entered in last 7d · /
    );
    expect(founderFunnelScopeLabel('all')).toMatch(/^All time · /);
    expect(founderFunnelScopeLabel('30d')).toContain('excl. internal/test');
  });

  it('reports loss for a downstream stage with a non-empty previous step', () => {
    const stage = zeroTail.stages[2];
    expect(founderFunnelStageFooter(stage, 2, false)).toBe(
      '−40 fewer accounts'
    );
    expect(founderFunnelStageFooter(stage, 2, true)).toBe(
      'Largest count gap · −40'
    );
  });
});

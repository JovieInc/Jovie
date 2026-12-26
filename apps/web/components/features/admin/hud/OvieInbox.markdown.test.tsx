import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { parseLinearAsk } from '@/lib/ovie/linear-ask';
import { prepareOperatorInboxBody } from '@/lib/ovie/linear-inbox-body';
import { PEN_DRAFT_JOV16823_BODY } from '@/lib/ovie/linear-inbox-body.fixtures';
import { OvieInbox } from './OvieInbox';
import { OvieInboxBody } from './OvieInboxBody';
import { OvieInboxMarkdownImage } from './OvieInboxMarkdownImage';

vi.mock('next/dynamic', async () => {
  const { OvieInboxBody } =
    await vi.importActual<typeof import('./OvieInboxBody')>('./OvieInboxBody');
  return {
    default: () => OvieInboxBody,
  };
});

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src: string }) => (
    <img alt={props.alt} src={props.src} />
  ),
}));

vi.mock('@/lib/ovie/read-operator-asks', () => ({
  readOperatorAsks: vi.fn(),
}));

const penDraftCase = (): OvieInboxCase => {
  const ask = parseLinearAsk(PEN_DRAFT_JOV16823_BODY);
  return {
    contract: 'jovie.interaction-case/v1',
    id: 'linear:pen-draft',
    kind: 'portfolio',
    source: { system: 'linear', id: 'pen-draft', revision: null },
    title: 'Pen draft for approval: chat-pitch-cards',
    body: prepareOperatorInboxBody(ask.body),
    recommendation: 'Review the draft picture before marking done.',
    owner: 'founder',
    state: 'needs_you',
    priority: 3,
    createdAt: '2026-12-07T23:30:00.000Z',
    nextAction: 'Review',
    waitingUntil: null,
    decisionDefault: null,
    confidence: null,
    evidence: ['https://linear.app/jovie/issue/JOV-16823'],
    decisionTarget: { kind: 'linear', id: 'pen-draft' },
  };
};

async function mount(caseItem: OvieInboxCase) {
  const { readOperatorAsks } = await import('@/lib/ovie/read-operator-asks');
  vi.mocked(readOperatorAsks).mockResolvedValue({
    cases: [caseItem],
    issues: [],
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ cases: [], issues: [] }), { status: 200 })
      )
  );

  render(
    <QueryClientProvider client={client}>
      <OvieInbox showQueue />
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('OvieInbox markdown images (JOV-16947)', () => {
  it('renders owned image components only for proxy paths', () => {
    const { rerender, container } = render(
      <OvieInboxMarkdownImage
        src='/api/admin/hud/linear-upload/asset/proof.png'
        alt='proof'
      />
    );
    expect(container.querySelector('img')).not.toBeNull();
    rerender(
      <OvieInboxMarkdownImage src='https://evil.example/x.png' alt='nope' />
    );
    expect(container.querySelector('img')).toBeNull();
    render(<OvieInboxBody body='Plain **markdown** body.' />);
  });
  it('fills the reading column in a document and stays short in a card', () => {
    const body = '![proof](/api/admin/hud/linear-upload/asset/proof.png)';
    const reader = render(<OvieInboxBody body={body} variant='document' />);
    expect(reader.container.querySelector('button')).toHaveClass('w-full');
    const card = render(<OvieInboxBody body={body} />);
    expect(card.container.querySelector('button')).not.toHaveClass('w-full');
  });
  it('renders linear portfolio bodies through the markdown detail pane', async () => {
    const linearPortfolio: OvieInboxCase = {
      ...penDraftCase(),
      id: 'linear:one',
      title: 'Pen draft for approval: claim',
      body: '**Review** the attached draft.',
      decisionTarget: { kind: 'linear', id: 'one' },
    };
    await mount(linearPortfolio);
    const body = await screen.findByTestId('ovie-inbox-body');
    await waitFor(() => {
      expect(body).toHaveTextContent('Review');
    });
  });

  it('renders pen-draft bodies with a proxy img and no raw upload URL text', async () => {
    await mount(penDraftCase());
    const body = await screen.findByTestId('ovie-inbox-body');
    await waitFor(() =>
      expect(
        body.querySelector('img[src^="/api/admin/hud/linear-upload/"]')
      ).not.toBeNull()
    );
    expect(body.textContent).not.toMatch(/uploads\.linear\.app/);
    expect(body.textContent).not.toMatch(/chat-pitch-cards/);
  });

  it('does not render hostile image schemes', async () => {
    const hostile: OvieInboxCase = {
      ...penDraftCase(),
      body: 'See ![x](javascript:alert(1)) and ![y](data:image/png;base64,aa)',
    };
    await mount(hostile);
    const body = await screen.findByTestId('ovie-inbox-body');
    expect(body.querySelector('img')).toBeNull();
  });
});

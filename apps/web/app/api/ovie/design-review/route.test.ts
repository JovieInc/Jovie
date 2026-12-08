import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DESIGN_REVIEW_INBOX_CATALOG } from '@/lib/ovie/design-review-inbox/catalog';
import { DESIGN_REVIEW_FEEDBACK_CONTRACT } from '@/lib/ovie/design-review-inbox/contract';

const mocks = vi.hoisted(() => ({
  entitlements: vi.fn(),
  readReceipt: vi.fn(),
  storeReceipt: vi.fn(),
  dispatch: vi.fn(),
}));

vi.mock('@/lib/ovie/privacy-lock/access', () => ({
  getOvieOperatorEntitlements: mocks.entitlements,
}));
vi.mock('@/lib/ovie/design-review-inbox/feedback-store.server', () => ({
  readDesignReviewFeedbackReceipt: mocks.readReceipt,
  storeDesignReviewFeedbackReceipt: mocks.storeReceipt,
}));
vi.mock('@/lib/ovie/design-review-inbox/dispatch-feedback.server', () => ({
  dispatchDesignReviewFeedback: mocks.dispatch,
}));

const { GET, POST } = await import('./route');

const url = 'https://jov.ie/api/ovie/design-review';
const admin = { isAuthenticated: true, isAdmin: true };

function feedbackBody(overrides: Record<string, unknown> = {}) {
  const item = DESIGN_REVIEW_INBOX_CATALOG[0]!;
  return {
    contract: DESIGN_REVIEW_FEEDBACK_CONTRACT,
    itemId: item.id,
    actionId: 'action-1',
    pins: [
      {
        id: 'p1',
        assetDigest: item.contentDigest,
        revision: item.revision,
        x: 0.5,
        y: 0.5,
        note: 'Rail alignment',
      },
    ],
    strokes: [],
    ...overrides,
  };
}

const post = (body: unknown) =>
  POST(
    new NextRequest(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  );

const get = (target = url) => new NextRequest(target);

describe('/api/ovie/design-review', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.entitlements.mockResolvedValue(admin);
    mocks.readReceipt.mockResolvedValue(null);
    mocks.storeReceipt.mockResolvedValue(undefined);
    mocks.dispatch.mockResolvedValue({
      linear: 'sent',
      pr: 'skipped',
    });
  });

  it('denies unauthenticated and non-admin reads', async () => {
    mocks.entitlements.mockResolvedValueOnce({
      isAuthenticated: false,
      isAdmin: false,
    });
    expect((await GET(get())).status).toBe(401);
    mocks.entitlements.mockResolvedValueOnce({
      isAuthenticated: true,
      isAdmin: false,
    });
    expect((await GET(get())).status).toBe(403);
  });

  it('lists catalog items and honors item selection', async () => {
    const list = await GET(get());
    expect(list.status).toBe(200);
    expect(list.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await list.json();
    expect(body.items).toHaveLength(DESIGN_REVIEW_INBOX_CATALOG.length);
    expect(body.selected).toEqual(DESIGN_REVIEW_INBOX_CATALOG[0]);

    const item = DESIGN_REVIEW_INBOX_CATALOG[1]!;
    const selected = await GET(get(`${url}?item=${item.id}`));
    expect((await selected.json()).selected).toMatchObject({ id: item.id });

    expect((await GET(get(`${url}?item=missing`))).status).toBe(404);
  });

  it('returns an existing receipt for duplicate action ids', async () => {
    const receipt = {
      contract: DESIGN_REVIEW_FEEDBACK_CONTRACT,
      actionId: 'action-1',
      itemId: DESIGN_REVIEW_INBOX_CATALOG[0]!.id,
      ack: true as const,
      delivery: { linear: 'sent', pr: 'skipped' },
    };
    mocks.readReceipt.mockResolvedValueOnce(receipt);
    const response = await post(feedbackBody());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ receipt, duplicate: true });
    expect(mocks.dispatch).not.toHaveBeenCalled();
  });

  it('validates item and marks before dispatching feedback', async () => {
    expect((await post(feedbackBody({ itemId: 'missing' }))).status).toBe(404);
    expect((await post(feedbackBody({ pins: [], strokes: [] }))).status).toBe(
      422
    );

    mocks.dispatch.mockResolvedValueOnce({
      linear: 'failed',
      pr: 'failed',
    });
    expect((await post(feedbackBody())).status).toBe(503);

    const ok = await post(feedbackBody({ actionId: 'action-2' }));
    expect(ok.status).toBe(200);
    expect(mocks.storeReceipt).toHaveBeenCalledOnce();
    expect(mocks.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'https://jov.ie' })
    );
  });
});

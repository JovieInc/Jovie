import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  KitArtboardView,
  KitCollection,
} from '@/lib/kits/kit-artboard-types';
import { KitArtboard } from './KitArtboard';

vi.mock('next/image', () => ({
  default: ({
    unoptimized: _u,
    fill: _f,
    ...props
  }: Record<string, unknown>) => <img alt='' {...(props as object)} />,
}));

const KIT = '11111111-1111-4111-8111-111111111111';
const ELEMENT = '22222222-2222-4222-8222-222222222222';

function frame(
  id: string,
  col: number,
  decision: 'pending' | 'kept' | 'passed' = 'pending'
) {
  return {
    id,
    cell: { col, row: 0 },
    decision,
    regions: [],
    shot: {
      keptShotId: null,
      assetVersionId: '33333333-3333-4333-8333-333333333333',
      url: `https://blob.example.test/${id}.png`,
      width: 1080,
      height: 1350,
    },
  };
}

function board(
  revision: number,
  frames: ReturnType<typeof frame>[]
): KitArtboardView {
  return {
    artboardId: 'board-1',
    kitId: KIT,
    head: {
      revision,
      parentRevision: revision - 1 || null,
      restoredFrom: null,
      operation: null,
      state: { columns: 4, frames },
    },
    revisions: [
      {
        revision,
        operationType: null,
        restoredFrom: null,
        createdAt: '2026-12-19T00:00:00.000Z',
      },
    ],
  };
}

const collection: KitCollection = {
  kit: { id: KIT, name: 'Retargeting kit' },
  elements: [
    {
      id: ELEMENT,
      name: 'Denim jacket',
      elementType: 'outfit',
      importPurpose: 'outfit',
      purposeSource: 'auto',
      pinnedVersionId: '44444444-4444-4444-8444-444444444444',
      version: 1,
      coverUrl: null,
    },
  ],
  keptShots: [],
};

afterEach(() => vi.unstubAllGlobals());

describe('KitArtboard', () => {
  it('keeps the focused frame with the right arrow and moves to the next pending frame', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        board: board(4, [frame('a', 0, 'kept'), frame('b', 1)]),
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(
      <KitArtboard
        initialBoard={board(3, [frame('a', 0), frame('b', 1)])}
        collection={collection}
      />
    );

    fireEvent.keyDown(screen.getByTestId('kit-frame-a'), { key: 'ArrowRight' });
    await waitFor(() =>
      expect(screen.getByTestId('kit-frame-a').dataset.decision).toBe('kept')
    );
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/kits/artboard');
    expect(JSON.parse(String(init.body))).toEqual({
      kitId: KIT,
      edit: {
        expectedRevision: 3,
        operation: { type: 'decide', frameId: 'a', decision: 'kept' },
      },
    });
    expect(screen.getByRole('status').textContent).toBe('Kept');
  });

  it('passes with the left arrow and shows a refusal without changing the board', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          error: 'The artboard changed. Reload to see the latest.',
        }),
      })
    );
    render(
      <KitArtboard
        initialBoard={board(3, [frame('a', 0)])}
        collection={collection}
      />
    );
    fireEvent.keyDown(screen.getByTestId('kit-frame-a'), { key: 'ArrowLeft' });
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain(
        'artboard changed'
      )
    );
    expect(screen.getByTestId('kit-frame-a').dataset.decision).toBe('pending');
  });

  it('retags an element purpose with one tap', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal('fetch', fetchMock);
    render(<KitArtboard initialBoard={board(1, [])} collection={collection} />);
    const prop = screen.getByRole('button', { name: 'Prop' });
    fireEvent.click(prop);
    expect(prop.getAttribute('aria-pressed')).toBe('true');
    expect(
      JSON.parse(
        String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)
      )
    ).toEqual({ elementId: ELEMENT, purpose: 'prop' });
    expect(screen.getByText(/No shots yet/)).toBeTruthy();
  });
});

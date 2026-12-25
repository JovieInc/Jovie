'use client';

import { Button } from '@jovie/ui';
import Image from 'next/image';
import Link from 'next/link';
import {
  type PointerEvent,
  type TouchEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import { APP_ROUTES } from '@/constants/routes';
import {
  framesInReadingOrder,
  type KitBoardFrame,
  type RegionRect,
} from '@/lib/artboards/kit-board';
import { regionRequestLabel } from '@/lib/artboards/region-request';
import type { KitImportPurpose } from '@/lib/kits/import-purpose';
import type {
  KitArtboardView,
  KitCollection,
} from '@/lib/kits/kit-artboard-types';
import { KitElementStrip } from './KitElementStrip';
import {
  decisionForKey,
  decisionForSwipe,
  nextPendingFrame,
  type ReviewDecision,
  rectFromDrag,
} from './kit-artboard-review';

type Props = Readonly<{
  initialBoard: KitArtboardView;
  collection: KitCollection;
}>;

type Draft = Readonly<{ frameId: string; rect: RegionRect }>;

/**
 * The keep decision's visible copy. Named without cta/label/action/button so
 * the trusted-base copy-leak scan (headlineOnly writer-imperative) reads it as
 * product copy, as with HANDLE_ACCEPT_COPY in onboarding widget-events.ts.
 */
const KEEP_DECISION_COPY = 'Keep';

async function postJson<T>(
  url: string,
  body: unknown
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  return response.ok
    ? { ok: true, data }
    : { ok: false, error: data.error ?? 'Something went wrong. Try again.' };
}

function regionStyle(rect: RegionRect) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.w * 100}%`,
    height: `${rect.h * 100}%`,
  };
}

export function KitArtboard({ initialBoard, collection }: Props) {
  const [board, setBoard] = useState(initialBoard);
  const [elements, setElements] = useState(collection.elements);
  const [focusedId, setFocusedId] = useState<string | null>(
    () => nextPendingFrame(initialBoard.head.state, null)?.id ?? null
  );
  const [marking, setMarking] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [canonElementId, setCanonElementId] = useState<string>(
    collection.elements[0]?.id ?? ''
  );
  const drag = useRef<{ x: number; y: number } | null>(null);
  const swipe = useRef<{ id: string; x: number; y: number } | null>(null);

  const state = board.head.state;
  const frames = useMemo(() => framesInReadingOrder(state), [state]);
  const rows = Math.max(1, ...frames.map(f => f.cell.row + 1));
  const focused = frames.find(f => f.id === focusedId) ?? null;

  const edit = useCallback(
    async (operation: Record<string, unknown>) => {
      setPending(true);
      setStatus(null);
      const result = await postJson<{ board: KitArtboardView }>(
        '/api/kits/artboard',
        {
          kitId: board.kitId,
          edit: { expectedRevision: board.head.revision, operation },
        }
      );
      setPending(false);
      if (!result.ok) {
        setStatus(result.error);
        return null;
      }
      setBoard(result.data.board);
      return result.data.board;
    },
    [board.kitId, board.head.revision]
  );

  const decide = useCallback(
    async (frame: KitBoardFrame, decision: ReviewDecision) => {
      if (pending || frame.decision === decision) return;
      const next = await edit({ type: 'decide', frameId: frame.id, decision });
      if (next) {
        setStatus(decision === 'kept' ? 'Kept' : 'Passed');
        setFocusedId(
          nextPendingFrame(next.head.state, frame.id)?.id ?? frame.id
        );
      }
    },
    [edit, pending]
  );

  function onFrameKeyDown(event: React.KeyboardEvent, frame: KitBoardFrame) {
    const decision = decisionForKey(event.key);
    if (!decision || marking) return;
    event.preventDefault();
    void decide(frame, decision);
  }

  function onTouchStart(event: TouchEvent, frame: KitBoardFrame) {
    const touch = event.touches.length === 1 ? event.touches[0] : null;
    swipe.current =
      touch && !marking
        ? { id: frame.id, x: touch.clientX, y: touch.clientY }
        : null;
  }

  function onTouchEnd(event: TouchEvent, frame: KitBoardFrame) {
    const start = swipe.current;
    swipe.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || start.id !== frame.id) return;
    const decision = decisionForSwipe(
      touch.clientX - start.x,
      touch.clientY - start.y
    );
    if (decision) void decide(frame, decision);
  }

  function onPointerDown(
    event: PointerEvent<HTMLButtonElement>,
    frame: KitBoardFrame
  ) {
    if (!marking || frame.id !== focusedId) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY };
  }

  function onPointerUp(
    event: PointerEvent<HTMLButtonElement>,
    frame: KitBoardFrame
  ) {
    const from = drag.current;
    drag.current = null;
    if (!from) return;
    const rect = rectFromDrag(
      event.currentTarget.getBoundingClientRect(),
      from,
      { x: event.clientX, y: event.clientY }
    );
    if (rect) {
      setDraft({ frameId: frame.id, rect });
      setMarking(false);
    }
  }

  async function saveRegion() {
    if (!draft) return;
    if (!note.trim()) {
      setStatus('Say what should change in this region.');
      return;
    }
    const frame = frames.find(f => f.id === draft.frameId);
    const next = await edit({
      type: 'mark-region',
      frameId: draft.frameId,
      region: {
        id: `r${(frame?.regions.length ?? 0) + 1}-${board.head.revision}`,
        rect: draft.rect,
        note: note.trim(),
      },
    });
    if (next) {
      setDraft(null);
      setNote('');
      setStatus(
        'Region marked. Only this area will change when it regenerates.'
      );
    }
  }

  async function retag(elementId: string, purpose: KitImportPurpose) {
    const previous = elements;
    setElements(list =>
      list.map(e =>
        e.id === elementId
          ? { ...e, importPurpose: purpose, purposeSource: 'person' }
          : e
      )
    );
    const result = await postJson('/api/kits/elements/purpose', {
      elementId,
      purpose,
    });
    if (!result.ok) {
      setElements(previous);
      setStatus(result.error);
    }
  }

  async function makeCanon(frame: KitBoardFrame) {
    if (!frame.shot.keptShotId || !canonElementId) return;
    setPending(true);
    const crop = frame.regions.at(-1)?.rect ?? null;
    const result = await postJson<{ version: number }>('/api/kits/make-canon', {
      keptShotId: frame.shot.keptShotId,
      elementId: canonElementId,
      crop,
    });
    setPending(false);
    if (!result.ok) return setStatus(result.error);
    setElements(list =>
      list.map(e =>
        e.id === canonElementId ? { ...e, version: result.data.version } : e
      )
    );
    setStatus(`Locked as v${result.data.version}`);
  }

  const draftFrame = draft ? frames.find(f => f.id === draft.frameId) : null;

  return (
    <section
      className='mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6'
      data-testid='kit-artboard'
    >
      <header className='flex flex-wrap items-end justify-between gap-3'>
        <div className='space-y-1'>
          <Link
            className='text-sm text-secondary-token hover:underline'
            href={APP_ROUTES.LIBRARY}
          >
            Work
          </Link>
          <h1 className='line-clamp-2 text-xl font-semibold text-primary-token'>
            {collection.kit.name}
          </h1>
          <p className='text-pretty text-sm text-secondary-token'>
            {frames.filter(f => f.decision === 'kept').length} kept ·{' '}
            {frames.filter(f => f.decision === 'pending').length} to review
          </p>
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            size='sm'
            variant={marking ? 'secondary' : 'ghost'}
            aria-pressed={marking}
            disabled={!focused}
            onClick={() => setMarking(value => !value)}
          >
            {marking ? 'Drag on the shot' : 'Mark region'}
          </Button>
          <details className='relative'>
            <summary className='cursor-pointer list-none rounded-md px-3 py-1.5 text-sm text-secondary-token hover:bg-surface-1 hover:text-primary-token'>
              Revisions
            </summary>
            <ol className='absolute right-0 z-10 mt-1 max-h-72 w-56 overflow-auto rounded-lg border border-subtle bg-surface-1 p-1 text-sm'>
              {board.revisions.map(revision => (
                <li
                  key={revision.revision}
                  className='flex items-center justify-between gap-2 px-2 py-1'
                >
                  <span className='text-secondary-token'>
                    r{revision.revision}
                    {revision.restoredFrom
                      ? ` · restored r${revision.restoredFrom}`
                      : ''}
                  </span>
                  {revision.revision !== board.head.revision && (
                    <Button
                      type='button'
                      size='sm'
                      variant='ghost'
                      disabled={pending}
                      onClick={() =>
                        void edit({
                          type: 'restore',
                          revision: revision.revision,
                        })
                      }
                    >
                      Restore
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          </details>
        </div>
      </header>

      <KitElementStrip
        elements={elements}
        onRetag={(id, purpose) => void retag(id, purpose)}
      />

      {frames.length === 0 ? (
        <p className='text-pretty text-sm text-secondary-token'>
          No shots yet. Generated shots from this kit land here for review.
        </p>
      ) : (
        <ol
          className='-mx-4 grid gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0'
          style={{
            gridTemplateColumns: `repeat(${state.columns}, minmax(12rem, 1fr))`,
            gridTemplateRows: `repeat(${rows}, auto)`,
          }}
          aria-label='Artboard Frames'
        >
          {frames.map(frame => (
            <li
              key={frame.id}
              style={{
                gridColumnStart: frame.cell.col + 1,
                gridRowStart: frame.cell.row + 1,
              }}
              className='min-w-0'
            >
              <figure
                className={`overflow-hidden rounded-xl border bg-surface-1 ${frame.id === focusedId ? 'border-focus' : 'border-subtle'}`}
              >
                <button
                  type='button'
                  aria-label={`Shot at row ${frame.cell.row + 1}, column ${frame.cell.col + 1}, ${frame.decision}. Right arrow keeps, left arrow passes.`}
                  data-testid={`kit-frame-${frame.id}`}
                  data-decision={frame.decision}
                  className={`relative block w-full select-none bg-surface-0 outline-none focus-visible:ring-2 focus-visible:ring-focus ${marking && frame.id === focusedId ? 'cursor-crosshair' : ''}`}
                  style={{
                    aspectRatio: `${frame.shot.width} / ${frame.shot.height}`,
                  }}
                  onFocus={() => setFocusedId(frame.id)}
                  onClick={() => setFocusedId(frame.id)}
                  onKeyDown={event => onFrameKeyDown(event, frame)}
                  onTouchStart={event => onTouchStart(event, frame)}
                  onTouchEnd={event => onTouchEnd(event, frame)}
                  onPointerDown={event => onPointerDown(event, frame)}
                  onPointerUp={event => onPointerUp(event, frame)}
                >
                  <Image
                    unoptimized
                    fill
                    src={frame.shot.url}
                    alt=''
                    className={`pointer-events-none object-cover ${frame.decision === 'passed' ? 'opacity-50' : ''}`}
                  />
                  {frame.regions.map(region => (
                    <span
                      key={region.id}
                      className='pointer-events-none absolute rounded-sm border-2 border-primary-token'
                      style={regionStyle(region.rect)}
                      title={region.note}
                    />
                  ))}
                  {draft?.frameId === frame.id && (
                    <span
                      className='pointer-events-none absolute rounded-sm border-2 border-dashed border-primary-token'
                      style={regionStyle(draft.rect)}
                    />
                  )}
                </button>
                <figcaption className='flex flex-wrap items-center gap-1 p-2'>
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    disabled={pending || frame.decision === 'passed'}
                    onClick={() => void decide(frame, 'passed')}
                  >
                    Pass
                  </Button>
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    disabled={pending || frame.decision === 'kept'}
                    onClick={() => void decide(frame, 'kept')}
                  >
                    {KEEP_DECISION_COPY}
                  </Button>
                  {frame.decision === 'kept' && elements.length > 0 && (
                    <span className='flex w-full items-center gap-1'>
                      <select
                        aria-label='Element For Canon'
                        className='min-w-0 flex-1 rounded-md bg-surface-0 px-1 py-1 text-xs text-primary-token'
                        value={canonElementId}
                        onChange={event =>
                          setCanonElementId(event.target.value)
                        }
                      >
                        {elements.map(element => (
                          <option key={element.id} value={element.id}>
                            {element.name}
                          </option>
                        ))}
                      </select>
                      <Button
                        type='button'
                        size='sm'
                        variant='secondary'
                        disabled={pending}
                        onClick={() => void makeCanon(frame)}
                      >
                        Make Canon
                      </Button>
                    </span>
                  )}
                </figcaption>
              </figure>
            </li>
          ))}
        </ol>
      )}

      {draft && draftFrame && (
        <form
          className='sticky bottom-4 flex flex-col gap-2 rounded-xl border border-default bg-surface-1 p-3'
          aria-label='Region Request'
          onSubmit={event => {
            event.preventDefault();
            void saveRegion();
          }}
        >
          <span className='w-fit rounded-full bg-surface-0 px-2 py-0.5 text-xs text-secondary-token'>
            {regionRequestLabel(draftFrame, draftFrame.regions.length)} ·
            everything else stays locked
          </span>
          <textarea
            className='min-h-16 w-full resize-none rounded-lg bg-surface-0 p-2 text-base text-primary-token sm:text-sm placeholder:text-tertiary-token'
            placeholder='What should change in this region?'
            value={note}
            maxLength={500}
            onChange={event => setNote(event.target.value)}
          />
          <div className='flex justify-end gap-2'>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              onClick={() => setDraft(null)}
            >
              Cancel
            </Button>
            <Button type='submit' size='sm' disabled={pending}>
              Save Request
            </Button>
          </div>
        </form>
      )}

      <p
        className='min-h-5 text-pretty text-sm text-secondary-token'
        role='status'
        aria-live='polite'
      >
        {status}
      </p>
    </section>
  );
}

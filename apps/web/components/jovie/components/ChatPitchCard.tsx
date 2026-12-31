'use client';

import {
  Button,
  HostDrawnTextarea,
  PlainButton,
  Skeleton,
  StackableBadgeGroup,
} from '@jovie/ui';
import { CompositeField } from '@jovie/ui/atoms/composite-field';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DspBadge, getDspLabel } from '@/components/atoms/DspBadge';
import { StateNotice } from '@/components/molecules/StateNotice';
import {
  type DraftText,
  type PitchSource,
  pitchOptions,
  REWRITE_LIMIT,
  REWRITES,
} from '@/lib/services/pitch/sheet';
import { submitRetryPrompt } from './ChatArtifactErrorCard';

type Option = ReturnType<typeof pitchOptions>[number];
type Action = (typeof REWRITES)[number];

interface ChatPitchCardProps extends PitchSource {
  readonly state: 'loading' | 'success' | 'error';
  readonly error?: string;
  readonly additional?: PitchSource[];
}

function PitchEditor({
  option,
  services,
}: {
  option: Option;
  services: React.ReactNode;
}) {
  const {
    original,
    edit,
    toolCallId,
    key,
    provider,
    label,
    releaseTitle,
    limit,
  } = option;
  const [draft, setDraft] = useState<DraftText>(edit ?? original);
  const [count, setCount] = useState(edit?.count);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<Action | 'copy' | null>(null);
  const [folded, setFolded] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writes = useRef(Promise.resolve());
  const open = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (
      globalThis.CSS?.supports?.('field-sizing', 'content') ||
      !globalThis.ResizeObserver
    )
      return;
    const fields = [title.current, bodyField.current];
    const measure = () => {
      for (const field of fields)
        if (field && field.clientWidth) {
          field.style.height = 'auto';
          field.style.height = field.scrollHeight + 'px';
        }
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (title.current?.parentElement)
      observer.observe(title.current.parentElement);
    return () => observer.disconnect();
  }, [draft, services]);
  const changed =
    draft.subjectLine !== original.subjectLine || draft.body !== original.body;
  const tooLong =
    draft.body.length > 2000 || (draft.subjectLine?.length ?? 0) > 120;
  const exhausted = count !== undefined && count >= REWRITE_LIMIT;
  const service = provider ? getDspLabel(provider) : label;

  function persist(next: DraftText, action?: Action) {
    if (pending.current) clearTimeout(pending.current);
    pending.current = null;
    if (!toolCallId) return;
    writes.current = writes.current.then(async () => {
      try {
        const response = await fetch('/api/chat/pitch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: !action,
          body: JSON.stringify({
            key,
            toolCallId,
            subjectLine: next.subjectLine,
            body: next.body,
            action,
          }),
        });
        const result = await response.json();
        if (typeof result.count === 'number') setCount(result.count);
        if (!response.ok) throw new Error();
        if (action)
          setDraft({ subjectLine: result.subjectLine, body: result.body });
        setUnsaved(false);
      } catch {
        if (action)
          setError('The pitch hasn’t changed. Try again in a moment.');
        else setUnsaved(true);
      } finally {
        if (action) setBusy(null);
      }
    });
  }

  function change(next: DraftText) {
    setDraft(next);
    setError('');
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => persist(next), 500);
  }
  function flush() {
    if (pending.current) persist(draft);
  }
  useEffect(() => {
    const save = () => {
      if (pending.current) persist(draft);
    };
    window.addEventListener('pagehide', save);
    return () => window.removeEventListener('pagehide', save);
  });

  async function copy() {
    setBusy('copy');
    setError('');
    try {
      await navigator.clipboard.writeText(
        draft.subjectLine
          ? `Subject: ${draft.subjectLine}\n\n${draft.body}`
          : draft.body
      );
      setFolded(true);
      requestAnimationFrame(() => open.current?.focus());
    } catch {
      setError('Couldn’t copy. Select the text and copy it manually.');
    } finally {
      setBusy(null);
    }
  }
  return (
    <section
      aria-label={`Pitch for ${service}`}
      className='system-b-chat-pitch-sheet'
      data-folded={folded}
    >
      <div
        aria-hidden={folded}
        inert={folded}
        className='system-b-chat-pitch-content'
      >
        <div className='flex flex-wrap items-start gap-2'>
          <CompositeField shape='md' className='system-b-chat-pitch-title'>
            <HostDrawnTextarea
              ref={title}
              rows={1}
              dir='auto'
              readOnly={!!busy}
              aria-label='Subject'
              placeholder={releaseTitle || 'Subject'}
              value={draft.subjectLine ?? ''}
              onChange={e => change({ ...draft, subjectLine: e.target.value })}
              onBlur={flush}
            />
          </CompositeField>
          <fieldset disabled={!!busy} className='min-w-0'>
            {services}
          </fieldset>
        </div>
        <CompositeField shape='md' className='system-b-chat-pitch-block-text'>
          <HostDrawnTextarea
            ref={bodyField}
            aria-label='Pitch'
            dir='auto'
            rows={1}
            readOnly={!!busy}
            value={draft.body}
            onChange={e => change({ ...draft, body: e.target.value })}
            onBlur={flush}
          />
        </CompositeField>
        <div className='flex flex-wrap items-center gap-1'>
          {REWRITES.map(action => (
            <Button
              key={action}
              type='button'
              size='sm'
              variant='ghost'
              disabled={!!busy || exhausted || !draft.body.trim() || tooLong}
              onClick={() => {
                setBusy(action);
                setError('');
                persist(draft, action);
                if (!toolCallId) {
                  setBusy(null);
                  setError('Open this pitch in chat to make changes.');
                }
              }}
            >
              {action}
            </Button>
          ))}
          <Button
            type='button'
            variant='primary'
            size='sm'
            className='ms-auto'
            disabled={!!busy || !draft.body}
            onClick={copy}
          >
            Copy Pitch
          </Button>
        </div>
        <div
          className='flex flex-wrap items-center gap-2 text-xs text-secondary-token'
          aria-live='polite'
        >
          {busy && busy !== 'copy' ? 'Rewriting…' : null}
          {tooLong && !exhausted ? (
            <span>
              For another draft, keep the subject within 120 characters and the
              pitch within 2,000.
            </span>
          ) : null}
          {exhausted ? (
            /* design: messages-out */
            <span>
              All {REWRITE_LIMIT} rewrites used. You can still edit the text.
            </span>
          ) : null}
          {limit && draft.body.length >= limit * 0.9 ? (
            <span className='system-b-chat-pitch-count'>
              {draft.body.length}/{limit}
            </span>
          ) : null}
          {changed && (
            <Button
              type='button'
              variant='link'
              size='sm'
              disabled={!!busy}
              onClick={() => {
                setDraft(original);
                setError('');
                persist(original);
              }}
            >
              Restore First Draft
            </Button>
          )}
        </div>
        {error && <p role='alert'>{error}</p>}
      </div>
      <div
        aria-hidden={!folded}
        inert={!folded}
        className='system-b-chat-pitch-content'
      >
        <div className='flex items-center gap-2 text-sm'>
          <span role='status' className='shrink-0'>
            {folded ? 'Pitch copied' : ''}
          </span>
          <span className='truncate text-secondary-token'>
            {releaseTitle ? releaseTitle + ' for ' : ''}
            {service}
          </span>
          <Button
            ref={open}
            type='button'
            variant='ghost'
            size='sm'
            className='ms-auto'
            onClick={() => {
              setFolded(false);
              requestAnimationFrame(() => title.current?.focus());
            }}
          >
            Open
          </Button>
        </div>
      </div>
      {unsaved && (
        <div role='alert'>
          Changes weren’t saved.{' '}
          <Button
            size='sm'
            variant='ghost'
            disabled={!!busy}
            onClick={() => persist(draft)}
          >
            Retry Save
          </Button>
        </div>
      )}
    </section>
  );
}

export function ChatPitchCard(props: ChatPitchCardProps) {
  const [active, setActive] = useState(0);
  if (props.state === 'loading')
    return (
      <div role='status' className='system-b-chat-pitch-loading'>
        Generating Pitch
        <div className='mt-3 grid gap-2'>
          <Skeleton height='h-3' />
          <Skeleton height='h-3' />
          <Skeleton height='h-3' className='w-3/5' />
        </div>
      </div>
    );
  if (props.state === 'error')
    return (
      <StateNotice
        state='section-failed'
        title='Your pitch didn’t come through'
        detail={props.error}
        quiet={{
          label: 'Try Again',
          onClick: () =>
            submitRetryPrompt('Please retry generating the pitch.'),
        }}
      />
    );
  const options = [props, ...(props.additional ?? [])].flatMap(pitchOptions);
  if (!options.length) return null;
  const selected = options[active] ? active : 0;
  const services = (
    <div className='flex flex-wrap items-center gap-1'>
      {options.map(({ provider, label, key, toolCallId }, i) => {
        const badge = provider ? (
          <DspBadge provider={provider} />
        ) : (
          // The same chip as the services beside it, with no mark to show.
          <StackableBadgeGroup
            items={[{ id: key, label }]}
            maxVisible={1}
            width='auto'
          />
        );
        return options.length === 1 ? (
          <span key={key}>{badge}</span>
        ) : (
          <PlainButton
            type='button'
            className='focus-ring flex aria-pressed:opacity-100 opacity-60'
            key={toolCallId + ':' + key}
            aria-label={provider ? getDspLabel(provider) : label}
            aria-pressed={i === selected}
            onClick={() => setActive(i)}
          >
            {badge}
          </PlainButton>
        );
      })}
    </div>
  );
  return options.map((option, i) => (
    <div key={option.toolCallId + ':' + option.key} hidden={i !== selected}>
      <PitchEditor
        option={option}
        services={i === selected ? services : null}
      />
    </div>
  ));
}

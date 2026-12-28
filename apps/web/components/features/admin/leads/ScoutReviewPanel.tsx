'use client';

import { Button, Input, NativeSelect, Textarea } from '@jovie/ui';
import { type FormEvent, useState } from 'react';
import {
  draftBlocks,
  MOMENTUM,
  PICKS,
  pickHold,
  type ScoutCommand,
  type ScoutFact,
  type ScoutRow,
  type ScoutSource,
  SPENDING,
  scoutCommand,
  scoutScore,
} from '@/lib/leads/scout';
import type { AdminLead } from '@/lib/queries';

const CHECKS = {
  adult: '18 or over',
  unrepresented: 'No manager or label found',
  unrelated: 'Not known to the founder',
  address: 'Address checked',
} as const;
const ANSWERS = [
  { value: 'unknown', label: 'Unknown' },
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];
const FACTS = { ...SPENDING, ...MOMENTUM };
type Editor = ScoutFact['key'] | 'pick' | 'checks' | 'draft';

function Proof({ source }: { readonly source: ScoutSource | null }) {
  if (!source) return <span className='text-tertiary-token'>Unknown</span>;
  return (
    <span className='flex flex-wrap items-center gap-1 text-app text-secondary-token'>
      <span>
        {source.status === 'confirmed'
          ? 'Confirmed'
          : source.status === 'dead'
            ? 'Dead source'
            : 'Unknown'}{' '}
        · {source.date}
      </span>
      <a
        href={source.url}
        target='_blank'
        rel='noopener noreferrer'
        className='break-all underline'
      >
        {new URL(source.url).hostname}
      </a>
    </span>
  );
}

function SourceFields({
  source,
  today,
  optional = false,
}: {
  readonly source?: ScoutSource | null;
  readonly today: string;
  readonly optional?: boolean;
}) {
  return (
    <>
      <Input
        label={optional ? 'Public age source' : 'Public page'}
        name='url'
        type='url'
        required={!optional}
        defaultValue={source?.url}
        maxLength={2048}
      />
      <div className='grid gap-2 sm:grid-cols-2'>
        <Input
          label='Observed On'
          type='date'
          name='date'
          max={today}
          defaultValue={source?.date ?? today}
          required={!optional}
        />
        <NativeSelect
          label='Source Check'
          name='status'
          defaultValue={source?.status ?? 'unknown'}
          required
          options={[
            { value: 'unknown', label: 'Unknown' },
            { value: 'confirmed', label: 'I Verified The Fact' },
            { value: 'dead', label: 'Dead Source' },
          ]}
        />
      </div>
    </>
  );
}

function readAction(editor: Editor, data: FormData) {
  const source = {
    url: data.get('url'),
    date: data.get('date'),
    status: data.get('status'),
  };
  switch (editor) {
    case 'pick':
      return {
        type: 'pick',
        pick: { purpose: data.get('purpose'), endsOn: data.get('endsOn') },
      };
    case 'draft':
      return { type: 'draft', text: data.get('text') };
    case 'checks':
      return {
        type: 'checks',
        checks: {
          adult: data.get('adult'),
          unrepresented: data.get('unrepresented'),
          unrelated: data.get('unrelated'),
          address: data.get('address'),
          proof: source.url ? source : null,
        },
      };
    default:
      return { type: 'fact', fact: { key: editor, source } };
  }
}

export function ScoutReviewPanel({
  row,
  lead,
  save,
  busy,
}: {
  readonly row: ScoutRow;
  readonly lead: AdminLead;
  readonly save: (command: ScoutCommand) => void;
  readonly busy: boolean;
}) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [invalid, setInvalid] = useState(false);
  const score = scoutScore(row.facts, row.today);
  const draft = row.lastDraft;
  const hold = pickHold(row.pick, row.today);
  const blocked = draftBlocks(row, row.holds, row.today);
  const input = {
    leadId: row.leadId,
    identity: row.identity,
    revision: row.revision,
  };
  const unavailable = busy || editor !== null || row.excluded;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const parsed = scoutCommand.safeParse({
      ...input,
      action: readAction(editor, new FormData(event.currentTarget)),
    });
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    save(parsed.data);
  }
  function form(kind: Editor) {
    if (editor !== kind) return null;
    return (
      <form
        onSubmit={submit}
        className='my-3 rounded-lg border border-subtle bg-surface-1 p-3'
      >
        <fieldset disabled={busy} className='min-w-0 space-y-3'>
          {kind === 'pick' ? (
            <>
              <NativeSelect
                label='Test'
                name='purpose'
                required
                options={PICKS.map(value => ({ value, label: value }))}
              />
              <Input
                label='Test Ends On (UTC)'
                name='endsOn'
                type='date'
                min={row.today}
                required
              />
              <p className='text-pretty text-app text-secondary-token'>
                Reserved through 30 days after the test ends.
              </p>
            </>
          ) : kind === 'checks' ? (
            <>
              {Object.entries(CHECKS).map(([key, label]) => (
                <NativeSelect
                  key={key}
                  label={label}
                  name={key}
                  defaultValue={row.checks[key as keyof typeof CHECKS]}
                  options={ANSWERS}
                  required
                />
              ))}
              <SourceFields
                source={row.checks.proof}
                today={row.today}
                optional
              />
            </>
          ) : kind === 'draft' ? (
            <>
              <Textarea
                label={`Note for ${lead.displayName || lead.linktreeHandle}`}
                name='text'
                required
                maxLength={2000}
                rows={5}
              />
              <p className='text-pretty text-app text-secondary-token'>
                Saving locks today’s scores with this draft. Nothing is sent.
              </p>
            </>
          ) : (
            <>
              <legend>{FACTS[kind]}</legend>
              <SourceFields
                source={row.facts.find(f => f.key === kind)?.source}
                today={row.today}
              />
            </>
          )}
          {invalid && (
            <p role='alert' className='text-pretty text-app text-error'>
              Check the entry. Use a public page and a valid date for evidence.
            </p>
          )}
          <div className='flex gap-2'>
            <Button type='submit' size='sm'>
              {busy ? 'Saving…' : kind === 'draft' ? 'Save Draft' : 'Save'}
            </Button>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              onClick={() => {
                setInvalid(false);
                setEditor(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </fieldset>
      </form>
    );
  }
  return (
    <div className='space-y-4'>
      <header>
        <h3 className='break-words text-balance text-base font-semibold'>
          {lead.displayName || lead.linktreeHandle}
        </h3>
        <p className='break-all text-app text-secondary-token'>
          @{lead.linktreeHandle} · {row.contactEmail || 'No address on file'}
        </p>
      </header>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <p className='text-app'>{hold ?? 'Not picked'}</p>
        {!hold && (
          <Button
            variant='secondary'
            size='sm'
            disabled={unavailable}
            onClick={() => setEditor('pick')}
          >
            Picked For
          </Button>
        )}
      </div>
      {form('pick')}
      {draft && (
        <details className='border-y border-subtle py-3'>
          <summary className='cursor-pointer text-app font-medium'>
            Locked {draft.at.slice(0, 10)} · Spending {draft.score.spending} ·
            Momentum {draft.score.momentum}
          </summary>
          <p className='mt-2 whitespace-pre-wrap break-words'>{draft.text}</p>
        </details>
      )}
      <p className='text-pretty text-app text-secondary-token'>
        Current · {row.today} UTC. No source, no point. A free link tool does
        not count.
      </p>
      {(
        [
          ['Spending', SPENDING, score.spending],
          ['Momentum', MOMENTUM, score.momentum],
        ] as const
      ).map(([label, group, value]) => (
        <section key={label}>
          <h4 className='text-balance font-semibold'>
            {label} · {value}/5
          </h4>
          <ul className='mt-1 divide-y divide-subtle'>
            {Object.entries(group).map(([key, name]) => {
              const item = row.facts.find(f => f.key === key);
              const id = key as ScoutFact['key'];
              return (
                <li key={key} className='py-1'>
                  <div className='flex items-center justify-between gap-2'>
                    <div className='min-w-0 text-app'>
                      <p>{name}</p>
                      <Proof source={item?.source ?? null} />
                      {item &&
                        !Object.values(scoutScore([item], row.today)).some(
                          Boolean
                        ) && <span>Not counted</span>}
                    </div>
                    <Button
                      size='sm'
                      variant='ghost'
                      disabled={unavailable}
                      aria-label={`Review ${name}`}
                      onClick={() => setEditor(id)}
                    >
                      {item ? 'Edit' : 'Add'}
                    </Button>
                  </div>
                  {form(id)}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <section className='border-t border-subtle pt-3'>
        <div className='flex items-center justify-between'>
          <h4 className='text-balance font-semibold'>
            Before Drafting · {blocked.filter(b => !b).length}/4
          </h4>
          <Button
            size='sm'
            variant='ghost'
            disabled={unavailable}
            onClick={() => setEditor('checks')}
          >
            Edit Checks
          </Button>
        </div>
        {Object.entries(CHECKS).map(([key, label], index) => {
          const answer = row.checks[key as keyof typeof CHECKS];
          const value =
            answer === 'yes' && blocked[index]
              ? 'Blocked'
              : ANSWERS.find(option => option.value === answer)?.label;
          return (
            <div key={key} className='flex justify-between gap-2 py-1 text-app'>
              <span>{label}</span>
              <span className='text-secondary-token'>{value}</span>
            </div>
          );
        })}
        <Proof source={row.checks.proof} />
        {row.holds.badAddress && (
          <p className='text-app'>A valid artist address is required.</p>
        )}
        {row.holds.represented && (
          <p className='text-app'>Representation found.</p>
        )}
        {row.holds.relationship && (
          <p className='text-app'>Existing relationship on file.</p>
        )}
        {form('checks')}
      </section>
      <div className='flex flex-wrap gap-2'>
        <Button
          disabled={unavailable || blocked.some(Boolean)}
          onClick={() => setEditor('draft')}
        >
          Draft A Note
        </Button>
        <Button
          variant='ghost'
          disabled={busy || editor !== null}
          onClick={() =>
            save({
              ...input,
              action: { type: 'exclude', excluded: !row.excluded },
            })
          }
        >
          {row.excluded ? 'Restore' : 'Leave Out'}
        </Button>
      </div>
      {form('draft')}
      <p className='text-app text-secondary-token'>
        Draft only. Nothing is sent from here.
      </p>
    </div>
  );
}

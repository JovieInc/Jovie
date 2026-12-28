'use client';

import { Button, Input } from '@jovie/ui';
import { useState } from 'react';

type Draft = { id: string; title: string; curator: string; expiresAt: Date };

interface Props {
  readonly initial: Draft[];
  readonly createAction: (data: FormData) => Promise<Draft | null>;
  readonly copyAction: (id: string) => Promise<string | null>;
  readonly disableAction: (id: string) => Promise<void>;
}

export function PlaylistDrafts({
  initial,
  createAction,
  copyAction,
  disableAction,
}: Props) {
  const [drafts, setDrafts] = useState(initial);
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);

  async function run(action: () => Promise<string>) {
    setPending(true);
    setStatus('');
    try {
      setStatus(await action());
    } catch {
      setStatus(
        'Could not complete that action. Check your staff session and browser permissions, then try again.'
      );
    } finally {
      setPending(false);
    }
  }

  async function copy(id: string) {
    const path = await copyAction(id);
    if (!path) return 'This link expired or was switched off.';
    await navigator.clipboard.writeText(
      new URL(path, window.location.origin).href
    );
    return 'Private link copied.';
  }

  return (
    <div className='mx-auto w-full max-w-2xl space-y-5 p-4 text-app text-primary-token'>
      <p className='text-pretty text-secondary-token'>
        Anyone with the link can open the draft for 60 days. Submissions are
        off.
      </p>
      <form
        method='post'
        autoComplete='off'
        className='grid gap-4 sm:grid-cols-2'
        onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          void run(async () => {
            const draft = await createAction(data);
            if (!draft)
              return 'Check the link and enter both names without email addresses.';
            setDrafts(rows => [draft, ...rows]);
            form.reset();
            return 'Draft created. Copy the link below.';
          });
        }}
      >
        <label htmlFor='draft-link' className='grid gap-1.5 sm:col-span-2'>
          Playlist link
          <Input
            id='draft-link'
            type='url'
            name='link'
            placeholder='https://open.spotify.com/playlist/…'
            maxLength={2048}
            required
          />
        </label>
        <label htmlFor='draft-title' className='grid gap-1.5'>
          Playlist name
          <Input id='draft-title' name='title' maxLength={240} required />
        </label>
        <label htmlFor='draft-curator' className='grid gap-1.5'>
          Curator name
          <Input id='draft-curator' name='curator' maxLength={120} required />
        </label>
        <Button type='submit' className='justify-self-start' disabled={pending}>
          Create
        </Button>
      </form>
      <p role='status' className='text-secondary-token'>
        {status}
      </p>
      <h2 className='line-clamp-2 text-balance font-semibold'>Active Drafts</h2>
      {drafts.length === 0 && (
        <p className='text-secondary-token'>No active drafts.</p>
      )}
      <ul className='divide-y divide-default'>
        {drafts.map(draft => (
          <li
            key={draft.id}
            className='flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between'
          >
            <div className='min-w-0 wrap-anywhere'>
              <h3 className='text-balance font-medium'>{draft.title}</h3>
              <p className='text-secondary-token'>
                {draft.curator} · Expires{' '}
                {draft.expiresAt.toISOString().slice(0, 10)} UTC
              </p>
            </div>
            <div className='flex shrink-0 gap-2'>
              {confirming === draft.id ? (
                <>
                  <Button
                    type='button'
                    variant='ghost'
                    disabled={pending}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type='button'
                    destructive
                    disabled={pending}
                    onClick={() =>
                      void run(async () => {
                        await disableAction(draft.id);
                        setDrafts(rows =>
                          rows.filter(row => row.id !== draft.id)
                        );
                        setConfirming(null);
                        return 'Link switched off.';
                      })
                    }
                  >
                    Confirm Switch Off
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type='button'
                    variant='secondary'
                    disabled={pending}
                    onClick={() => void run(() => copy(draft.id))}
                  >
                    Copy Link
                  </Button>
                  <Button
                    type='button'
                    variant='ghost'
                    disabled={pending}
                    onClick={() => setConfirming(draft.id)}
                  >
                    Switch Off
                  </Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

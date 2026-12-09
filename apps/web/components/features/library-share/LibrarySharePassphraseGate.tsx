'use client';

import { Button, Input } from '@jovie/ui';
import { Lock } from 'lucide-react';
import { useState } from 'react';

interface LibrarySharePassphraseGateProps {
  readonly title: string;
  readonly artistName: string;
  readonly onUnlock: (passphrase: string) => Promise<boolean>;
}

export function LibrarySharePassphraseGate({
  title,
  artistName,
  onUnlock,
}: LibrarySharePassphraseGateProps) {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passphrase.trim().length === 0) {
      setError('Enter the passphrase to unlock this share.');
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const ok = await onUnlock(passphrase);
      if (!ok) {
        setError('Incorrect passphrase. Try again.');
        setLoading(false);
      }
    } catch {
      // A rejected unlock (offline, expired link) must not leave the gate
      // spinning with no way to retry.
      setError(
        'We could not unlock this. Check your connection and try again.'
      );
      setLoading(false);
    }
  }

  return (
    <div
      className='mx-auto flex w-full max-w-md flex-col items-center px-4 py-16 text-center'
      data-testid='library-share-passphrase-gate'
    >
      <span className='mb-4 grid h-12 w-12 place-items-center rounded-full border border-subtle bg-surface-1'>
        <Lock className='h-5 w-5 text-secondary-token' strokeWidth={2.25} />
      </span>
      <h1 className='text-xl font-semibold tracking-tight text-primary-token'>
        {title}
      </h1>
      <p className='mt-2 text-sm text-secondary-token'>
        Shared by {artistName}. Enter the passphrase to view this drop.
      </p>
      <form className='mt-8 w-full space-y-3' onSubmit={handleSubmit}>
        <label className='sr-only' htmlFor='library-share-passphrase'>
          Passphrase
        </label>
        <Input
          id='library-share-passphrase'
          type='password'
          autoComplete='current-password'
          value={passphrase}
          onChange={event => setPassphrase(event.target.value)}
          placeholder='Passphrase'
          variant={error ? 'error' : 'default'}
          disabled={loading}
        />
        {error ? (
          <p className='text-left text-sm text-error' role='alert'>
            {error}
          </p>
        ) : null}
        <Button
          type='submit'
          variant='primary'
          disabled={loading}
          className='w-full'
        >
          {loading ? 'Unlocking…' : 'Unlock drop'}
        </Button>
      </form>
    </div>
  );
}

'use client';

import { Button } from '@jovie/ui';
import { useEffect, useRef, useState } from 'react';

type ReleaseOption = { id: string; title: string };

export function DocumentReleasePicker({
  documentId,
  releaseId,
  onChange,
}: Readonly<{
  documentId: string;
  releaseId: string | null;
  onChange: (releaseId: string | null) => void;
}>) {
  const [releases, setReleases] = useState<ReleaseOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (releases) selectRef.current?.focus();
  }, [releases]);
  const releaseTitle = releases?.find(
    release => release.id === releaseId
  )?.title;

  async function loadReleases() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/library/documents/releases');
      if (!response.ok) throw new Error('Release list failed');
      const result: { releases: ReleaseOption[] } = await response.json();
      if (!Array.isArray(result.releases))
        throw new Error('Invalid release list');
      setReleases(result.releases);
    } catch {
      setError('Could not load releases. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function saveRelease(nextReleaseId: string | null) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/library/documents/releases', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId, releaseId: nextReleaseId }),
      });
      if (!response.ok) throw new Error('Release change failed');
      onChange(nextReleaseId);
    } catch {
      setError('Could not change the release. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className='min-w-0 text-xs text-secondary-token'>
      {releases ? (
        <label className='flex items-center gap-2'>
          Release
          <select
            ref={selectRef}
            className='min-w-0 max-w-full rounded border border-subtle bg-surface-1 px-2 py-1 text-primary-token'
            value={releaseTitle ? (releaseId ?? '') : ''}
            disabled={busy}
            onChange={event => void saveRelease(event.target.value || null)}
          >
            <option value=''>No release</option>
            {releases.map(release => (
              <option key={release.id} value={release.id}>
                {release.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <Button
          size='sm'
          variant='ghost'
          disabled={busy}
          onClick={loadReleases}
        >
          {releaseId ? 'Change Release' : 'Attach To Release'}
        </Button>
      )}
      {error ? <p role='alert'>{error}</p> : null}
    </div>
  );
}

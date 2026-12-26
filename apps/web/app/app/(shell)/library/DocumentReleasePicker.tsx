'use client';

import { Button } from '@jovie/ui';
import { useCallback, useState } from 'react';
import { CatalogPicker } from '@/components/features/library/CatalogPicker';

const noReleaseLabel = 'No release';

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
  const focusSelect = useCallback((select: HTMLButtonElement | null) => {
    select?.focus();
  }, []);
  const noRelease = 'no-release';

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
        <label
          htmlFor={`document-release-${documentId}`}
          className='flex items-center gap-2'
        >
          Release
          <CatalogPicker
            id={`document-release-${documentId}`}
            label='Release'
            triggerRef={focusSelect}
            disabled={busy}
            value={releaseId ?? noRelease}
            placeholder={noReleaseLabel}
            onValueChange={id => void saveRelease(id === noRelease ? null : id)}
            options={[
              { value: noRelease, label: noReleaseLabel },
              ...releases.map(release => ({
                value: release.id,
                label: release.title,
              })),
            ]}
          />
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

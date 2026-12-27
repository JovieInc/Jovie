'use client';

import { Button } from '@jovie/ui';
import { useCallback, useEffect, useState } from 'react';
import { CatalogPicker } from '@/components/features/library/CatalogPicker';

const noReleaseLabel = 'No release';

type ReleaseOption = { id: string; title: string };

type ReleaseSelection = { releaseId: string | null } & (
  | { documentId: string }
  | { videoId: string }
);

// Only an explicit picker selection writes the association.
async function saveReleaseSelection(selection: ReleaseSelection) {
  const response = await fetch(
    'videoId' in selection
      ? '/api/library/relationships'
      : '/api/library/documents/releases',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selection),
    }
  );
  if (!response.ok) throw new Error('Could not save selection');
}

export function DocumentReleasePicker({
  documentId,
  autoLoad = false,
  video = false,
  releaseId,
  onChange,
}: Readonly<{
  documentId: string;
  autoLoad?: boolean;
  video?: boolean;
  releaseId: string | null;
  onChange: (releaseId: string | null) => void;
}>) {
  const [releases, setReleases] = useState<ReleaseOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const focusSelect = useCallback((select: HTMLButtonElement | null) => {
    select?.focus();
  }, []);
  const noRelease = 'none';

  const loadReleases = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/library/documents/releases');
      if (!response.ok) throw new Error('Could not load options');
      const result: { releases: ReleaseOption[] } = await response.json();
      if (!Array.isArray(result.releases)) throw new Error('Invalid response');
      setReleases(result.releases);
    } catch {
      setError('Could not load releases. Try again.');
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    if (autoLoad) void loadReleases();
  }, [autoLoad, loadReleases]);

  async function saveRelease(nextReleaseId: string | null) {
    setBusy(true);
    setError('');
    try {
      await saveReleaseSelection(
        video
          ? { videoId: documentId, releaseId: nextReleaseId }
          : { documentId, releaseId: nextReleaseId }
      );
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
              ...(video ? [] : [{ value: noRelease, label: noReleaseLabel }]),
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

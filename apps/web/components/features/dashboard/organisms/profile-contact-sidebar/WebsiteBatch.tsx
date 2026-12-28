'use client';

import { Button, Input } from '@jovie/ui';
import { useEffect, useRef, useState } from 'react';
import { MAX_WEBSITE_LINKS } from '@/lib/profile/social-link-limits';
import { FetchError } from '@/lib/queries/fetch';
import {
  type DetectedLink,
  detectLinkForReview,
} from '@/lib/utils/platform-detection';

interface Row {
  link: DetectedLink;
  error?: string;
  saved?: boolean;
}

function prepareRows(text: string): Row[] {
  const seen = new Set<string>();
  return text
    .split(/\r?\n/, MAX_WEBSITE_LINKS + 1)
    .map(line => line.trim())
    .filter(Boolean)
    .map((url, i) => {
      const link = detectLinkForReview(url.slice(0, 2049));
      if (url.length > 2048) return { link, error: 'Use a shorter address.' };
      const key =
        link.platform.id === 'website' ? link.normalizedUrl : link.platform.id;
      if (i >= MAX_WEBSITE_LINKS)
        return {
          link,
          error: `Only the first ${MAX_WEBSITE_LINKS} lines can be added. Paste the rest separately.`,
        };
      if (!link.isValid)
        return { link, error: link.error ?? 'Check the address.' };
      if (seen.has(key)) return { link, error: 'Already in this list.' };
      seen.add(key);
      return { link };
    });
}

export function WebsiteBatch({
  text,
  onSave,
  onClose,
}: Readonly<{
  text: string;
  onSave: (link: DetectedLink) => Promise<void>;
  onClose: () => void;
}>) {
  const [rows, setRows] = useState(() =>
    prepareRows(text).map(row => ({ ...row, id: crypto.randomUUID() }))
  );
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  useEffect(
    () => () => {
      inFlight.current = false;
    },
    []
  );
  const pending = rows.some(row => !row.saved && !row.error);
  function update(index: number, patch: Partial<Row>) {
    setRows(current =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }
  async function save() {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    for (const [index, row] of rows.entries()) {
      if (!inFlight.current) return;
      if (row.error || row.saved) continue;
      try {
        const title = row.link.suggestedTitle.trim();
        await onSave(
          row.link.platform.id === 'website' &&
            (!title || /^not sure[.!?]?$/i.test(title))
            ? detectLinkForReview(row.link.originalUrl)
            : row.link
        );
        update(index, { saved: true });
      } catch (error) {
        const message =
          error instanceof FetchError ? error.parsedBody?.error : null;
        update(index, {
          error:
            typeof message === 'string'
              ? message
              : 'Save not confirmed. Check your links before trying again.',
        });
      }
    }
    setSaving(false);
    inFlight.current = false;
  }
  return (
    <div className='space-y-3' aria-busy={saving}>
      <ol className='space-y-3'>
        {rows.map(({ link, error, saved, id }, index) => (
          <li key={id} className='space-y-1'>
            <p className='break-all text-xs text-secondary-token'>
              {link.originalUrl}
            </p>
            {!error && !saved && link.platform.id === 'website' && (
              <Input
                aria-label={`Link name ${index + 1}`}
                maxLength={80}
                disabled={saving}
                value={link.suggestedTitle}
                placeholder='Link name'
                onChange={event =>
                  update(index, {
                    link: { ...link, suggestedTitle: event.target.value },
                  })
                }
              />
            )}
            <p role='status' className='text-xs text-secondary-token'>
              {error ?? (saved ? 'Added' : null)}
            </p>
          </li>
        ))}
      </ol>
      <div className='flex items-center gap-2'>
        {pending && (
          <Button size='sm' disabled={saving} onClick={save}>
            {saving ? 'Checking…' : 'Add to page'}
          </Button>
        )}
        <Button size='sm' variant='ghost' disabled={saving} onClick={onClose}>
          {pending ? 'Cancel' : 'Done'}
        </Button>
      </div>
    </div>
  );
}

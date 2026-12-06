'use client';

import { Button } from '@jovie/ui';
import Image from 'next/image';
import { useState, useTransition } from 'react';
import { revokePhotoApproval } from './actions';

export function ApprovedPhotoCard({
  assetId,
  capturedAt,
  editedUrl,
  originalUrl,
}: {
  readonly assetId: string;
  readonly capturedAt: string;
  readonly editedUrl: string;
  readonly originalUrl: string | null;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revokeFailed, setRevokeFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const date = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(capturedAt));
  const imageUrl = showOriginal && originalUrl ? originalUrl : editedUrl;

  return (
    <figure className='overflow-hidden rounded-xl border border-subtle bg-surface-1'>
      <div className='relative aspect-square bg-surface-0'>
        <Image
          unoptimized
          fill
          src={imageUrl}
          alt={`${showOriginal ? 'Original' : 'Edited'} photo from ${date}`}
          className='object-cover'
        />
      </div>
      <figcaption className='space-y-1 p-2 text-sm'>
        <time className='block text-secondary-token' dateTime={capturedAt}>
          {date}
        </time>
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          {originalUrl && (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              aria-pressed={showOriginal}
              onClick={() => setShowOriginal(!showOriginal)}
            >
              Original
            </Button>
          )}
          {confirmRevoke ? (
            <>
              <Button
                type='button'
                size='sm'
                variant='primary'
                destructive
                disabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    setRevokeFailed(false);
                    try {
                      await revokePhotoApproval(assetId);
                    } catch {
                      setRevokeFailed(true);
                    }
                  })
                }
              >
                Confirm Revoke
              </Button>
              <Button
                type='button'
                size='sm'
                variant='ghost'
                disabled={pending}
                onClick={() => {
                  setConfirmRevoke(false);
                  setRevokeFailed(false);
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              onClick={() => setConfirmRevoke(true)}
            >
              Revoke
            </Button>
          )}
        </div>
        {revokeFailed && (
          <p role='alert' className='text-error'>
            Could not revoke approval. Try again.
          </p>
        )}
      </figcaption>
    </figure>
  );
}

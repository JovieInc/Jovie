'use client';
// @coverage-via apps/web/components/features/admin/hud/OvieInbox.markdown.test.tsx

import { Button } from '@jovie/ui';
import Image from 'next/image';
import { useState } from 'react';
import { Dialog, DialogBody, DialogTitle } from '@/components/organisms/Dialog';
import { LINEAR_UPLOAD_PROXY_PREFIX } from '@/lib/ovie/linear-inbox-body';

function isAllowedOperatorInboxImageSrc(src: string): boolean {
  return (
    src.startsWith(LINEAR_UPLOAD_PROXY_PREFIX) ||
    src.startsWith('/api/admin/hud/visual-qa/')
  );
}

/** Inline image for Operator Inbox — only same-origin, operator-gated paths. */
export function OvieInboxMarkdownImage({
  src,
  alt,
}: {
  readonly src?: string | Blob;
  readonly alt?: string;
}) {
  const [zoomed, setZoomed] = useState(false);
  if (!src || typeof src !== 'string' || !isAllowedOperatorInboxImageSrc(src)) {
    return null;
  }
  return (
    <>
      <Button
        variant='ghost'
        size='sm'
        className='max-w-full cursor-zoom-in'
        aria-label={alt ? `Open image: ${alt}` : 'Open image fullscreen'}
        onClick={() => setZoomed(true)}
      >
        <Image
          src={src}
          alt={alt ?? ''}
          width={960}
          height={540}
          unoptimized
          loading='lazy'
          className='h-auto max-h-64 max-w-full object-contain'
        />
      </Button>
      <Dialog open={zoomed} onClose={() => setZoomed(false)} size='5xl'>
        <DialogTitle>
          <span className='block truncate'>{alt || 'Attached image'}</span>
        </DialogTitle>
        <DialogBody>
          {zoomed ? (
            <Image
              src={src}
              alt={alt ?? ''}
              width={1920}
              height={1080}
              unoptimized
              className='h-auto max-h-96 w-full object-contain'
            />
          ) : null}
        </DialogBody>
      </Dialog>
    </>
  );
}

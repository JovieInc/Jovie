'use client';

import { Button, Input } from '@jovie/ui';
import { Check, Copy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/components/feedback';
import { FormField } from '@/components/molecules/FormField';
import { Dialog, DialogBody, DialogTitle } from '@/components/organisms/Dialog';
import { copyRichTextToClipboard, copyToClipboard } from '@/hooks/useClipboard';
import {
  buildEmailSignature,
  type EmailSignatureInput,
} from '@/lib/email-signature/build-signature';

type CopyKind = 'rich' | 'text';

const LINE_MAX_LENGTH = 80;

interface EmailSignatureDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly input: EmailSignatureInput | null;
}

function buildPreviewDocument(signatureHtml: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;padding:16px;background:transparent;}img{max-width:100%;}</style></head><body>${signatureHtml}</body></html>`;
}

export function EmailSignatureDialog({
  open,
  onClose,
  input,
}: EmailSignatureDialogProps) {
  // null keeps the profile's own line; typing replaces it for this copy only.
  const [line, setLine] = useState<string | null>(null);
  const signature = useMemo(
    () =>
      input
        ? buildEmailSignature({ ...input, tagline: line ?? input.tagline })
        : null,
    [input, line]
  );
  const previewSrcDoc = useMemo(
    () => (signature ? buildPreviewDocument(signature.html) : null),
    [signature]
  );
  const [recentCopy, setRecentCopy] = useState<CopyKind | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const pendingCopy = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => pendingCopy.current?.abort();
  }, [open, signature]);

  // Closing drops the copied feedback and the typed line during render, so no effect has to
  // reset state when the open prop changes.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) {
      setRecentCopy(null);
      setLine(null);
    }
  }

  useEffect(() => {
    if (recentCopy === null) return;
    const timeout = setTimeout(() => setRecentCopy(null), 1800);
    return () => clearTimeout(timeout);
  }, [recentCopy]);

  const handleCopy = async (kind: CopyKind) => {
    if (!signature) return;
    pendingCopy.current?.abort();
    const request = new AbortController();
    pendingCopy.current = request;
    const ok =
      kind === 'rich'
        ? await copyRichTextToClipboard(signature)
        : await copyToClipboard(signature.text);
    if (request.signal.aborted) return;
    if (ok) {
      setRecentCopy(kind);
      toast.success(
        kind === 'rich'
          ? 'Email Signature copied'
          : 'Plain text signature copied'
      );
    } else {
      toast.error('Failed to copy signature');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} size='2xl'>
      <DialogTitle>Email Signature</DialogTitle>
      <DialogBody className='space-y-4'>
        <p className='text-xs text-tertiary-token'>
          Paste this into Gmail, Apple Mail, or Outlook. Every email becomes a
          link back to the Jovie profile.
        </p>
        {input ? (
          <FormField label='Line Under The Name'>
            <Input
              value={line ?? input.tagline ?? ''}
              onChange={event => setLine(event.target.value)}
              maxLength={LINE_MAX_LENGTH}
              placeholder='What you do'
              autoComplete='off'
            />
          </FormField>
        ) : null}
        <div className='overflow-hidden rounded-md border border-subtle bg-surface-0'>
          {previewSrcDoc ? (
            <iframe
              data-testid='email-signature-preview'
              title='Email Signature preview'
              sandbox=''
              srcDoc={previewSrcDoc}
              className='block h-48 w-full border-0 bg-on-media'
            />
          ) : (
            <p className='p-4 text-xs text-tertiary-token'>
              Profile data is unavailable. Please retry once the profile loads.
            </p>
          )}
        </div>
        <div className='flex flex-wrap items-center justify-end gap-2'>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            disabled={!signature}
            onClick={() => {
              void handleCopy('text');
            }}
          >
            {recentCopy === 'text' ? (
              <Check className='size-3' />
            ) : (
              <Copy className='size-3' />
            )}
            Copy As Plain Text
          </Button>
          <Button
            type='button'
            variant='primary'
            size='sm'
            disabled={!signature}
            onClick={() => {
              void handleCopy('rich');
            }}
          >
            {recentCopy === 'rich' ? (
              <Check className='size-3' />
            ) : (
              <Copy className='size-3' />
            )}
            Copy Signature
          </Button>
        </div>
      </DialogBody>
    </Dialog>
  );
}

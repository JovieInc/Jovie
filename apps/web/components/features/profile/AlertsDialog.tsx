'use client';

import { IconButton, ViewportDialog } from '@jovie/ui';
import { X } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { createPortal } from 'react-dom';
import { useConsentCardYield } from './artist-notifications-cta/consent-card-yield';

type AlertsDialogProps = Readonly<{
  title: string;
  description: string;
  onClose: () => void;
  children?: ReactNode;
  inline?: boolean;
  portalContainer?: HTMLElement | null;
}>;

// Keep the entire task inside Safari's visual viewport, including when the
// keyboard pans the page without resizing the layout viewport.
export function AlertsDialog({
  title,
  description,
  onClose,
  children,
  inline,
  portalContainer,
}: AlertsDialogProps) {
  useConsentCardYield(!inline);
  const heading = useId();
  const detail = useId();
  const panel = (
    <div
      className='w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl bg-surface-1 px-5 pt-3 pb-8 text-left text-primary-token md:rounded-3xl'
      data-testid='profile-mobile-notifications-flow'
      style={{
        paddingBottom: 'max(var(--space-8), env(safe-area-inset-bottom))',
      }}
    >
      <div className='flex items-center justify-between gap-2'>
        <h2
          id={heading}
          aria-live='polite'
          className='text-balance text-xl font-semibold leading-6 wrap-anywhere'
        >
          {title}
        </h2>
        <IconButton
          variant='ghost'
          size='xl'
          ariaLabel='Close'
          onClick={onClose}
          className='-mr-2 shrink-0'
        >
          <X aria-hidden size={20} />
        </IconButton>
      </div>
      <p
        id={detail}
        className='mt-1 mb-5 text-base leading-snug text-secondary-token wrap-anywhere'
      >
        {description}
      </p>
      {children}
    </div>
  );
  if (inline) return <div className='flex justify-center'>{panel}</div>;
  if (typeof document === 'undefined' || portalContainer === null) return null;
  return createPortal(
    <ViewportDialog
      labelledBy={heading}
      describedBy={detail}
      onDismiss={onClose}
    >
      {panel}
    </ViewportDialog>,
    portalContainer ?? document.body
  );
}

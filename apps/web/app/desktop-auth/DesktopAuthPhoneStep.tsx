import { Button } from '@jovie/ui';
import type { ReactNode, RefObject } from 'react';
import { DesktopAuthHeading } from './DesktopAuthSharedView';

// Sized to fit the 350px handoff window beside the code field; the 4-module
// quiet zone is drawn inside the white SVG so the tile needs no padding.
export const QR_CODE_SIZE = 192;
export const QR_QUIET_ZONE_MODULES = 4;

interface DesktopAuthPhoneStepProps {
  readonly children: ReactNode;
  readonly qrError: string | null;
  readonly qrSvg: string | null;
  readonly sectionRef: RefObject<HTMLElement | null>;
  readonly status: ReactNode;
  readonly supportingCopy: string;
}

/**
 * The phone step sits beside its QR so the wide, short handoff window shows
 * the code field, Back and Cancel without scrolling (JOV-6709).
 */
export function DesktopAuthPhoneStep({
  children,
  qrError,
  qrSvg,
  sectionRef,
  status,
  supportingCopy,
}: DesktopAuthPhoneStepProps) {
  return (
    <div
      className='@container flex w-full max-w-2xl flex-col items-center'
      data-auth-selected-method='qr'
      data-testid='desktop-auth-hierarchy'
    >
      <section
        ref={sectionRef}
        aria-label='Phone Sign-in Instructions'
        className='flex w-full flex-col items-center gap-6 focus-visible:outline-none @lg:flex-row @lg:items-center @lg:gap-8'
        data-desktop-auth-state={
          qrError ? 'qr-error' : qrSvg ? 'qr' : 'qr-loading'
        }
        data-testid='desktop-auth-qr'
        tabIndex={-1}
      >
        {qrError ? null : qrSvg ? (
          <div
            aria-label='QR Code With Your Sign-in Link'
            className='size-48 shrink-0 overflow-hidden rounded-lg bg-on-media [&_svg]:size-full'
            data-testid='desktop-auth-qr-tile'
            // biome-ignore lint/security/noDangerouslySetInnerHtml: generateQrCodeSvg emits a static QR matrix; the auth URL is data, never markup
            dangerouslySetInnerHTML={{ __html: qrSvg }}
            role='img'
          />
        ) : (
          <div
            aria-hidden
            className='size-48 shrink-0 rounded-lg bg-surface-0'
            data-testid='desktop-auth-qr-tile'
          />
        )}
        <div className='flex w-full min-w-0 flex-1 flex-col items-center @lg:items-start'>
          <DesktopAuthHeading align='start' copy={supportingCopy} />
          {children}
          {status}
        </div>
      </section>
    </div>
  );
}

/** Back and Cancel for a Mac build that cannot redeem a return code. */
export function DesktopAuthPhoneStepActions({
  cancelButton,
  onBack,
}: {
  readonly cancelButton: ReactNode;
  readonly onBack: () => void;
}) {
  return (
    <div className='mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 @lg:justify-start'>
      <Button type='button' variant='link' size='sm' onClick={onBack}>
        Back To Sign-in Options
      </Button>
      {cancelButton}
    </div>
  );
}

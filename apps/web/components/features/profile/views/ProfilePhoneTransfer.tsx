'use client';

import { Button } from '@jovie/ui';
import { Smartphone } from 'lucide-react';
import { use, useId, useState } from 'react';
import { QRCode } from '@/components/molecules/QRCode';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PROFILE_PHONE_TRANSFER_MEDIA_QUERY } from '../contracts';
import { ProfilePhoneTransferContext } from '../profile-phone-transfer-context';

export function ProfilePhoneTransferSlot() {
  const handle = use(ProfilePhoneTransferContext);
  return handle ? <ProfilePhoneTransfer handle={handle} /> : null;
}

export function ProfilePhoneTransfer({ handle }: Readonly<{ handle: string }>) {
  const available = useMediaQuery(PROFILE_PHONE_TRANSFER_MEDIA_QUERY);
  const [url, setUrl] = useState<string | null>(null);
  const qrId = useId();
  if (!available) return null;

  return (
    <>
      <Button
        type='button'
        variant='tertiary'
        size='md'
        className='mt-0.5 w-full justify-start'
        aria-expanded={url !== null}
        aria-controls={qrId}
        onClick={() =>
          setUrl(
            url
              ? null
              : `${globalThis.location.origin}/${encodeURIComponent(handle)}`
          )
        }
      >
        <span className='flex min-h-11 items-center gap-3 pl-1'>
          <Smartphone className='size-4' aria-hidden='true' />
          Open On Phone
        </span>
      </Button>
      <div id={qrId} hidden={!url}>
        {url && (
          <div className='flex justify-center py-2'>
            <QRCode
              data={url}
              label='Scan To Open This Profile On Your Phone'
            />
          </div>
        )}
      </div>
    </>
  );
}

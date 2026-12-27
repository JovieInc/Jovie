'use client';

import { Button, RadioGroup, RadioGroupItem } from '@jovie/ui';
import { useState } from 'react';
import {
  isProofPlace,
  PROOF_PLACE_LABELS,
  proofPasteText,
} from '@/lib/claim/artist-proof';
import { PROOF_PLACES, type ProofPlace } from '@/lib/claim/claim-verification';
import { CopyProofText } from './CopyProofText';

export function ProofForm({
  handle,
  code,
  expiresAt,
  sendProofAction,
}: {
  readonly handle: string;
  readonly code: string;
  readonly expiresAt: Date;
  readonly sendProofAction: (code: string, formData: FormData) => Promise<void>;
}) {
  const [selected, setSelected] = useState<ProofPlace>('spotify_bio');
  return (
    <form
      action={sendProofAction.bind(null, code)}
      className='rounded-[20px] bg-surface-1 bg-[radial-gradient(120%_90%_at_0%_0%,color-mix(in_oklab,var(--color-accent-blue)_48%,transparent),transparent_70%)] px-[18px] py-5 text-start text-sm shadow-xl ring-1 ring-inset ring-on-media/10 sm:p-7'
    >
      <ol className='ms-5 list-decimal space-y-5 marker:text-secondary-token'>
        <li className='ps-2.5'>
          <p className='mb-2 font-medium'>Copy this line</p>
          <CopyProofText text={proofPasteText(handle, code)} />
          <p className='sr-only'>
            If the text doesn’t fit, end it right after the code. This code
            works until{' '}
            {expiresAt.toLocaleDateString('en-US', {
              month: 'long',
              day: 'numeric',
              timeZone: 'UTC',
            })}
            .
          </p>
        </li>
        <li className='ps-2.5'>
          <p id='proof-place' className='mb-1 font-medium'>
            Paste it in one of your bios
          </p>
          <RadioGroup
            name='place'
            aria-labelledby='proof-place'
            value={selected}
            onValueChange={place => {
              if (isProofPlace(place)) setSelected(place);
            }}
            className='flex flex-wrap'
          >
            {PROOF_PLACES.map(place => (
              <label
                key={place}
                htmlFor={place}
                className='me-1.5 relative flex min-h-11 cursor-pointer items-center'
              >
                <RadioGroupItem
                  id={place}
                  value={place}
                  className='peer sr-only'
                />
                <span className='flex h-8 items-center rounded-full bg-on-media/10 px-3 text-[13px] font-medium peer-data-[state=checked]:bg-on-media/20 peer-data-[state=checked]:ring-2 peer-data-[state=checked]:ring-inset peer-data-[state=checked]:ring-current peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2'>
                  {PROOF_PLACE_LABELS[place].replace(/ bio$/, '')}
                </span>
              </label>
            ))}
          </RadioGroup>
          {selected !== 'spotify_bio' && (
            <p className='mt-1 text-[13px] leading-[18px] text-secondary-token'>
              Outside Spotify, your Spotify page has to link to that account.
            </p>
          )}
        </li>
        <li className='ps-2.5'>
          <p className='font-medium'>Tell us it’s there</p>
          <Button
            type='submit'
            variant='primary'
            className='mt-2.5 w-full whitespace-normal'
          >
            {`It’s In My ${PROOF_PLACE_LABELS[selected].replace(/ bio$/, '')} Bio`}
          </Button>
        </li>
      </ol>
    </form>
  );
}

'use client';

import { Button } from '@jovie/ui';
import { useState } from 'react';
import { PROOF_PLACE_LABELS, proofPasteText } from '@/lib/claim/artist-proof';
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
      className='rounded-[20px] bg-surface-1 bg-[radial-gradient(120%_90%_at_0%_0%,color-mix(in_oklab,var(--color-accent-blue)_48%,transparent),transparent_70%)] px-[18px] py-5 text-start text-sm shadow-xl ring-1 ring-inset ring-white/10 sm:p-7'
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
          <fieldset className='min-w-0'>
            <legend className='float-start mb-1 font-medium'>
              Paste it in one of your bios
            </legend>
            <div className='clear-both flex flex-wrap gap-x-1.5'>
              {PROOF_PLACES.map(place => (
                <label
                  key={place}
                  className='flex min-h-11 cursor-pointer items-center'
                >
                  <input
                    type='radio'
                    className='peer sr-only'
                    name='place'
                    value={place}
                    checked={selected === place}
                    onChange={() => setSelected(place)}
                  />
                  <span className='flex h-8 items-center rounded-full bg-white/10 px-3 text-[13px] font-medium peer-checked:bg-white/20 peer-checked:ring-2 peer-checked:ring-inset peer-checked:ring-current peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2'>
                    {PROOF_PLACE_LABELS[place].replace(/ bio$/, '')}
                  </span>
                </label>
              ))}
            </div>
            {selected !== 'spotify_bio' && (
              <p className='mt-1 text-[13px] leading-[18px] text-secondary-token'>
                Outside Spotify, your Spotify page has to link to that account.
              </p>
            )}
          </fieldset>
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

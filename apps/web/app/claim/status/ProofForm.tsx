'use client';

import { Button, RadioGroup, RadioGroupItem } from '@jovie/ui';
import { useState } from 'react';
import { paidScreen } from '@/lib/billing/offer/paid';
import {
  isProofPlace,
  PROOF_PLACE_LABELS,
  PROOF_WARNING,
  proofPasteText,
} from '@/lib/claim/artist-proof';
import { PROOF_PLACES, type ProofPlace } from '@/lib/claim/claim-verification';
import { CopyProofText } from './CopyProofText';
import styles from './ProofForm.module.css';

const [copy, paste, tell] = paidScreen.steps;
export function ProofForm({
  handle,
  code,
  expiresAt,
  place: sentPlace = 'spotify_bio',
  sendProofAction,
}: {
  readonly handle: string;
  readonly code: string;
  readonly expiresAt: Date;
  /** Where the artist already said the code is, when they come back. */
  readonly place?: ProofPlace;
  readonly sendProofAction: (code: string, formData: FormData) => Promise<void>;
}) {
  const [selected, setSelected] = useState<ProofPlace>(sentPlace);
  const text = proofPasteText(handle, code, selected);
  const place = PROOF_PLACE_LABELS[selected].replace(/ bio$/, '');
  return (
    <form
      action={sendProofAction.bind(null, code)}
      className={`${styles.panel} relative isolate rounded-2xl before:absolute before:inset-0 before:-z-10 before:rounded-2xl before:pointer-events-none before:content-empty bg-surface-1 px-4 py-5 text-start text-sm shadow-xl ring-1 ring-inset ring-on-media/10 sm:p-7`}
    >
      <ol className='ms-5 list-decimal space-y-5 marker:text-secondary-token'>
        <li className='ps-2.5'>
          <p className='mb-2 font-medium'>{copy}</p>
          {/* A new line is a new copy, so the button stops saying Copied. */}
          <CopyProofText key={text} text={text} />
          {!text.includes(PROOF_WARNING) && (
            <p className='mt-2 text-pretty text-xs leading-5 text-secondary-token'>
              {PROOF_WARNING}
            </p>
          )}
          <p className='sr-only'>
            This code works until{' '}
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
            {paste.replace(/:.*/, ':')}
          </p>
          <RadioGroup
            name='place'
            aria-labelledby='proof-place'
            value={selected}
            onValueChange={next => {
              if (isProofPlace(next)) setSelected(next);
            }}
            className='flex flex-wrap'
          >
            {PROOF_PLACES.map(option => (
              <label
                key={option}
                htmlFor={option}
                className='relative flex min-h-11 cursor-pointer items-center'
              >
                <RadioGroupItem
                  id={option}
                  value={option}
                  className='peer absolute sr-only'
                />
                <span className='flex h-8 items-center rounded-full bg-on-media/10 px-3 text-xs font-medium peer-aria-checked:bg-on-media/20 peer-aria-checked:ring-2 peer-aria-checked:ring-inset peer-aria-checked:ring-current peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2'>
                  {PROOF_PLACE_LABELS[option].replace(/ bio$/, '')}
                </span>
              </label>
            ))}
          </RadioGroup>
          {selected !== 'spotify_bio' && (
            <p className='mt-1 text-pretty text-xs leading-5 text-secondary-token'>
              {paidScreen.otherBios(place)}
            </p>
          )}
        </li>
        <li className='ps-2.5'>
          <p className='font-medium'>{tell}</p>
          <Button
            type='submit'
            variant='primary'
            className='mt-2.5 w-full whitespace-normal'
          >
            {paidScreen.submit(place)}
          </Button>
        </li>
      </ol>
    </form>
  );
}

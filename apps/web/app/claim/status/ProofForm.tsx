import { Button, RadioGroup, RadioGroupItem } from '@jovie/ui';
import { PROOF_PLACE_LABELS, proofPasteText } from '@/lib/claim/artist-proof';
import { PROOF_PLACES } from '@/lib/claim/claim-verification';
import { CopyProofText } from './CopyProofText';

const DATE = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

/** The text to paste, and where the artist put it. */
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
  return (
    <>
      <CopyProofText text={proofPasteText(handle, code)} />
      <form action={sendProofAction.bind(null, code)} className='space-y-4'>
        <fieldset className='space-y-3'>
          <legend
            id='proof-place'
            className='mb-3 text-sm font-medium text-primary-token'
          >
            Where did you put it?
          </legend>
          <RadioGroup name='place' required aria-labelledby='proof-place'>
            {PROOF_PLACES.map(place => (
              <label
                key={place}
                htmlFor={`proof-${place}`}
                className='flex min-h-11 items-center gap-3 text-sm text-primary-token'
              >
                <RadioGroupItem id={`proof-${place}`} value={place} />
                {PROOF_PLACE_LABELS[place]}
              </label>
            ))}
          </RadioGroup>
        </fieldset>
        <p className='text-pretty text-sm text-secondary-token'>
          Anywhere other than Spotify counts only if your Spotify artist page
          links to that account. If the text doesn’t fit, end it right after the
          code. This code works until {DATE.format(expiresAt)}.
        </p>
        <Button type='submit' variant='primary' size='lg'>
          I Added The Text
        </Button>
      </form>
    </>
  );
}

'use client';

import {
  Input,
  PlainButton,
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
  Textarea,
} from '@jovie/ui';
import { ChevronRight, Mail, X } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import { InvisibleTurnstile } from '@/components/atoms/InvisibleTurnstile';
import { track } from '@/lib/analytics';
import {
  type InquiryCategory,
  type InquiryRecipient,
  inquiryTerritory,
} from '@/lib/contacts/inquiry';
import { readVisitorCountryCookie } from '@/lib/discography/storefront';
import { findBestTerritoryMatch } from '@/lib/inbox/territory';
import type { Artist } from '@/types/db';
import './BookingPressRow.css';

interface RowProps {
  readonly artist: Artist;
  readonly afterShelf?: boolean;
  readonly desktop?: boolean;
}

export function BookingPressRow({ artist, afterShelf, desktop }: RowProps) {
  const recipients = artist.inquiryRecipients;
  if (!recipients?.length) return null;
  const booking = recipients.some(item => item.category === 'booking');
  const both = booking && recipients.some(item => item.category === 'press');
  const title = both ? 'Booking & Press' : booking ? 'Booking' : 'Press';
  return (
    <Sheet>
      <SheetTrigger asChild>
        <PlainButton
          type='button'
          className='inquiry-row'
          data-after-shelf={afterShelf}
          data-desktop={desktop}
          aria-haspopup='dialog'
          onClick={() => {
            track('profile_inquiry_open', { profileId: artist.id });
          }}
        >
          <Mail size={19} aria-hidden />
          {title}
          <ChevronRight size={17} aria-hidden />
        </PlainButton>
      </SheetTrigger>
      <SheetContent
        side='bottom'
        className='mx-auto w-full max-w-md'
        overlayProps={{ className: 'inquiry-overlay' }}
        hideClose
        aria-describedby={undefined}
      >
        <div className='inquiry-sheet'>
          <header>
            <SheetTitle>{title}</SheetTitle>
            <SheetClose asChild>
              <PlainButton aria-label='Close'>
                <X size={20} />
              </PlainButton>
            </SheetClose>
          </header>
          <InquiryForm
            recipients={recipients}
            both={both}
            profileId={artist.id}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

// Structured contact fields share the same label, required state and validation.
function InquiryField({
  children,
  ...props
}: Readonly<{
  children: string;
  name: 'venue' | 'outlet' | 'email' | 'date' | 'deadline';
  type: 'text' | 'email' | 'date';
  maxLength?: number;
  autoComplete?: string;
  required?: boolean;
}>) {
  const id = useId();
  return (
    <label htmlFor={id}>
      {children}
      <Input id={id} required {...props} />
    </label>
  );
}

function InquiryForm({
  recipients,
  both,
  profileId,
}: {
  readonly recipients: readonly InquiryRecipient[];
  readonly both: boolean;
  readonly profileId: string;
}) {
  const [category, select] = useState<InquiryCategory>(
    both ? 'booking' : recipients[0].category
  );
  const cityId = useId();
  const messageId = useId();
  const [city, setCity] = useState('');
  const [status, setStatus] = useState<
    'idle' | 'invalid' | 'sending' | 'failed'
  >('idle');
  const [sent, setSent] = useState('');
  const [token, setToken] = useState('');
  const [reset, setReset] = useState(0);
  const request = useRef({ body: '', id: '' });
  const booking = category === 'booking';
  const role = booking ? 'booking agent' : 'press contact';
  const recipient = findBestTerritoryMatch(
    recipients.filter(item => item.category === category),
    inquiryTerritory(booking ? city : null, readVisitorCountryCookie())
  );
  const busy = status === 'sending';
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    if (
      !form.reportValidity() ||
      Object.keys(fields).some(
        key =>
          form.querySelector<HTMLInputElement>(`[name="${key}"]`)?.required &&
          !String(fields[key]).trim()
      )
    ) {
      setStatus('invalid');
      return;
    }
    const body = JSON.stringify({ profileId, category, ...fields });
    if (body !== request.current.body)
      request.current = { body, id: crypto.randomUUID() };
    setStatus('sending');
    try {
      const response = await fetch('/api/profile/inquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId,
          category,
          ...fields,
          requestId: request.current.id,
          token,
        }),
      });
      if (!response.ok) throw new Error('Unsent');
      const result = await response.json();
      if (!result.sent) throw new Error('Unsent');
      setSent(
        `Sent to ${result.name || 'the ' + role}. They'll reply to ${fields.email}.`
      );
    } catch {
      setToken('');
      setReset(n => n + 1);
      setStatus('failed');
    }
  }
  if (sent)
    return (
      <p className='text-pretty' role='status'>
        {sent}
      </p>
    );
  return (
    <>
      <InvisibleTurnstile onToken={setToken} resetSignal={reset} />
      <form onSubmit={submit} noValidate className='ph-no-capture'>
        <fieldset disabled={busy}>
          {both && (
            <div className='inquiry-switch'>
              {(['booking', 'press'] as const).map(value => (
                <PlainButton
                  key={value}
                  type='button'
                  aria-pressed={value === category}
                  onClick={() => {
                    select(value);
                    setStatus('idle');
                  }}
                >
                  {value === 'booking' ? 'Book a Show' : 'Press'}
                </PlainButton>
              ))}
            </div>
          )}
          {booking ? (
            <div className='inquiry-pair'>
              <InquiryField name='date' type='date'>
                Date
              </InquiryField>
              <label htmlFor={cityId}>
                City
                <Input
                  id={cityId}
                  name='city'
                  value={city}
                  onChange={e => setCity(e.target.value)}
                  required
                  maxLength={100}
                />
              </label>
            </div>
          ) : null}
          <InquiryField
            key={category}
            name={booking ? 'venue' : 'outlet'}
            type='text'
            maxLength={160}
          >
            {booking ? 'Venue or event' : 'Your outlet'}
          </InquiryField>
          <InquiryField
            name='email'
            type='email'
            autoComplete='email'
            maxLength={254}
          >
            Your email
          </InquiryField>
          {booking ? (
            <label htmlFor={messageId} key='details'>
              Anything else
              <Textarea
                id={messageId}
                name='details'
                rows={1}
                placeholder='Fee, set length, other details'
                maxLength={1500}
              />
            </label>
          ) : (
            <>
              <label htmlFor={messageId}>
                What you need
                <Textarea
                  id={messageId}
                  name='need'
                  rows={3}
                  required
                  maxLength={1500}
                />
              </label>
              <InquiryField name='deadline' type='date' required={false}>
                Deadline (optional)
              </InquiryField>
            </>
          )}
          <Input
            type='hidden'
            name='website'
            autoComplete='off'
            tabIndex={-1}
          />

          {status === 'invalid' && (
            <p className='text-pretty' role='alert'>
              Fill in the required fields and check your email address.
            </p>
          )}
          {status === 'failed' && (
            <p className='text-pretty' role='alert'>
              Your request wasn’t sent. Please try again.
            </p>
          )}
          <PlainButton className='inquiry-send' type='submit'>
            {busy
              ? 'Sending…'
              : status === 'failed'
                ? 'Try Again'
                : booking
                  ? 'Send to Booking'
                  : 'Send to Press'}
          </PlainButton>
          <small>
            Goes to{' '}
            {recipient?.name ? `${recipient.name}, ${role}` : 'the ' + role}.
            They reply by email.
          </small>
        </fieldset>
      </form>
    </>
  );
}

'use client';

import {
  DialogContent,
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
  const contentProps = {
    hideClose: true,
    'aria-describedby': undefined,
    overlayProps: { className: 'inquiry-overlay' },
    children: (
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
    ),
  };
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
      {desktop ? (
        <DialogContent {...contentProps} className='max-w-md' />
      ) : (
        <SheetContent
          {...contentProps}
          side='bottom'
          className='mx-auto w-full max-w-md'
        />
      )}
    </Sheet>
  );
}

const fieldErrors: Record<string, string> = {
  date: 'Choose a date.',
  city: 'Enter a city.',
  venue: 'Enter a venue or event.',
  email: 'Enter a valid email address.',
  outlet: 'Enter your outlet.',
  need: 'Tell us what you need.',
  deadline: 'Check the deadline.',
};

type FieldControl = HTMLInputElement | HTMLTextAreaElement;

function invalidField(field: FieldControl) {
  return !field.validity.valid || (field.required && !field.value.trim());
}

function InquiryField({
  children,
  error,
  type,
  rows,
  placeholder,
  ...props
}: Readonly<{
  children: string;
  name: string;
  error?: string;
  type: 'text' | 'email' | 'date' | 'textarea';
  maxLength?: number;
  autoComplete?: string;
  required?: boolean;
  rows?: number;
  placeholder?: string;
  value?: string;
  onChange?: (event: React.ChangeEvent<FieldControl>) => void;
}>) {
  const id = useId();
  const control = {
    id,
    required: true,
    ...props,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? id + '-error' : undefined,
  };
  return (
    <div className='inquiry-field'>
      <label htmlFor={id}>{children}</label>
      {type === 'textarea' ? (
        <Textarea {...control} rows={rows} placeholder={placeholder} />
      ) : (
        <Input
          {...control}
          type={type}
          pattern={type === 'email' ? '.+@.+[.][a-zA-Z]{2,}' : undefined}
        />
      )}
      {error && (
        <span id={id + '-error'} role='alert'>
          {error}
        </span>
      )}
    </div>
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [city, setCity] = useState('');
  const [status, setStatus] = useState<
    'idle' | 'unknown' | 'sending' | 'failed'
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
    const invalid = Array.from(
      form.querySelectorAll<FieldControl>(
        'input:not([type="hidden"]), textarea'
      )
    ).filter(invalidField);
    setErrors(
      Object.fromEntries(
        invalid.map(field => [field.name, fieldErrors[field.name]])
      )
    );
    if (invalid.length) {
      setStatus('idle');
      invalid[0].focus();
      return;
    }
    const fields = Object.fromEntries(new FormData(form));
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
      const result = await response.json();
      if (!response.ok || !result.sent) {
        setStatus(
          result.sent === false && !result.unconfirmed ? 'failed' : 'unknown'
        );
        setToken('');
        setReset(n => n + 1);
        return;
      }
      setSent(
        `Sent to ${result.name || 'the ' + role}. They'll reply to ${fields.email}.`
      );
    } catch {
      setToken('');
      setReset(n => n + 1);
      setStatus('unknown');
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
      <form
        onSubmit={submit}
        onInput={event => {
          const field = event.target;
          if (
            (field instanceof HTMLInputElement ||
              field instanceof HTMLTextAreaElement) &&
            errors[field.name] &&
            !invalidField(field)
          ) {
            setErrors(current => {
              const next = { ...current };
              delete next[field.name];
              return next;
            });
          }
        }}
        noValidate
        className='ph-no-capture'
      >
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
                    setErrors({});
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
              <InquiryField name='date' type='date' error={errors.date}>
                Date
              </InquiryField>
              <InquiryField
                name='city'
                type='text'
                error={errors.city}
                value={city}
                onChange={event => setCity(event.target.value)}
                maxLength={100}
              >
                City
              </InquiryField>
            </div>
          ) : null}
          <InquiryField
            key={category}
            error={errors[booking ? 'venue' : 'outlet']}
            name={booking ? 'venue' : 'outlet'}
            type='text'
            maxLength={160}
          >
            {booking ? 'Venue or event' : 'Your outlet'}
          </InquiryField>
          <InquiryField
            name='email'
            error={errors.email}
            type='email'
            autoComplete='email'
            maxLength={254}
          >
            Your email
          </InquiryField>
          {booking ? (
            <InquiryField
              key='details'
              name='details'
              type='textarea'
              rows={1}
              required={false}
              placeholder='Fee, set length, other details'
              maxLength={1500}
            >
              Anything else (optional)
            </InquiryField>
          ) : (
            <>
              <InquiryField
                name='need'
                type='textarea'
                error={errors.need}
                rows={3}
                maxLength={1500}
              >
                What you need
              </InquiryField>
              <InquiryField
                name='deadline'
                type='date'
                required={false}
                error={errors.deadline}
              >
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

          {status === 'unknown' && (
            <p className='text-pretty' role='alert'>
              We couldn’t confirm it was sent.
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
              : status === 'failed' || status === 'unknown'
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

'use client';

import { Button, Textarea } from '@jovie/ui';
import { type FormEvent, useId, useState, useTransition } from 'react';
import {
  type FaceApprovals,
  faceApprovalsInputLimit,
  getFaceApprovalsError,
} from '@/lib/releases/face-approvals';

type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; message: string };

type SaveRoster = (input: {
  faces: FaceApprovals;
  revision: number;
}) => Promise<SaveResult>;

export interface ReleaseFaceApprovalsProps {
  readonly initialFaces: FaceApprovals;
  readonly initialRevision: number;
  readonly save: SaveRoster;
}

function readLabels(form: FormData, name: keyof FaceApprovals) {
  return String(form.get(name) ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

export function ReleaseFaceApprovals({
  initialFaces,
  initialRevision,
  save,
}: ReleaseFaceApprovalsProps) {
  const fieldId = useId();
  const [revision, setRevision] = useState(initialRevision);
  const [message, setMessage] = useState('');
  const [pending, startTransition] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const form = new FormData(event.currentTarget);
    const faces = {
      approved: readLabels(form, 'approved'),
      unapproved: readLabels(form, 'unapproved'),
    };
    const validationError = getFaceApprovalsError(faces);

    if (validationError) {
      setMessage(validationError);
      return;
    }

    setMessage('Saving…');
    startTransition(async () => {
      try {
        const saved = await save({ faces, revision });
        if (saved.ok) {
          setRevision(saved.revision);
          setMessage('Face approvals saved.');
        } else {
          setMessage(saved.message);
        }
      } catch {
        setMessage('Could not save face approvals. Try again.');
      }
    });
  }

  return (
    <section
      aria-labelledby='release-face-approvals-title'
      className='space-y-2'
    >
      <h2
        id='release-face-approvals-title'
        className='px-1 text-xs font-medium text-pretty text-secondary-token'
      >
        Face Approvals
      </h2>
      <form
        onSubmit={handleSubmit}
        className='space-y-3 px-1'
        aria-busy={pending}
      >
        <p className='text-pretty text-sm text-secondary-token'>
          Add one face label per line, such as a scene and timestamp. Use
          Approved for faces with permission already on file.
        </p>
        <div className='grid gap-3 sm:grid-cols-2'>
          <div className='space-y-1 text-sm font-medium'>
            <label htmlFor={`${fieldId}-approved`}>Approved</label>
            <Textarea
              id={`${fieldId}-approved`}
              name='approved'
              maxLength={faceApprovalsInputLimit}
              rows={4}
              readOnly={pending}
              defaultValue={initialFaces.approved.join('\n')}
            />
          </div>
          <div className='space-y-1 text-sm font-medium'>
            <label htmlFor={`${fieldId}-unapproved`}>Unapproved</label>
            <Textarea
              id={`${fieldId}-unapproved`}
              name='unapproved'
              maxLength={faceApprovalsInputLimit}
              rows={4}
              readOnly={pending}
              defaultValue={initialFaces.unapproved.join('\n')}
            />
          </div>
        </div>
        <Button type='submit' aria-disabled={pending} size='sm'>
          Save Face Approvals
        </Button>
        <p role='status' className='min-h-10 text-sm text-secondary-token'>
          {message}
        </p>
      </form>
    </section>
  );
}

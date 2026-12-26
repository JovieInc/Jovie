'use client';

import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@jovie/ui';
import { useId, useRef, useState, useTransition } from 'react';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import { ContentSectionHeader } from '@/components/molecules/ContentSectionHeader';
import { isArtworkClearedForCanvas } from '@/lib/services/canvas/artwork-face-clearance';
import type {
  ArtworkFace,
  ArtworkFaceReview,
  ArtworkFaceReviewInput,
} from '@/lib/services/canvas/artwork-face-review';

const initialFace: ArtworkFace = { label: '', decision: 'pending' };
const removeRowLabel = 'Remove Row';

export interface ArtworkFaceReviewPanelProps {
  readonly releaseId: string;
  readonly artworkUrl: string;
  readonly savedReview: ArtworkFaceReview | null;
  readonly saveReview: (
    releaseId: string,
    input: ArtworkFaceReviewInput
  ) => Promise<{ review?: ArtworkFaceReview; error?: string }>;
}

export function ArtworkFaceReviewPanel({
  releaseId,
  artworkUrl,
  savedReview,
  saveReview,
}: ArtworkFaceReviewPanelProps) {
  const idPrefix = useId();
  const [review, setReview] = useState(savedReview);
  const [noFaces, setNoFaces] = useState(
    savedReview?.assessment.kind === 'no-faces'
  );
  const [faces, setFaces] = useState(() =>
    (savedReview?.assessment.kind === 'faces'
      ? savedReview.assessment.faces
      : [initialFace]
    ).map((face, id) => ({ ...face, id }))
  );
  const nextId = useRef(faces.length);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [saving, startTransition] = useTransition();

  function updateFace(id: number, patch: Partial<ArtworkFace>) {
    setDirty(true);
    setFaces(current =>
      current.map(face => (face.id === id ? { ...face, ...patch } : face))
    );
  }

  function save() {
    setError('');
    startTransition(async () => {
      try {
        const result = await saveReview(releaseId, {
          artworkUrl,
          assessment: noFaces
            ? { kind: 'no-faces' }
            : {
                kind: 'faces',
                faces: faces.map(({ label, decision }) => ({
                  label,
                  decision,
                })),
              },
        });
        if (result.error) {
          setError(result.error);
          return;
        }
        if (result.review) {
          setReview(result.review);
          setDirty(false);
        }
      } catch {
        setError('Unable to save the review. Try again.');
      }
    });
  }

  let status = 'Review required before Canvas generation.';
  if (review) {
    status = isArtworkClearedForCanvas(review)
      ? 'Artwork review saved. Cleared for Canvas.'
      : 'Artwork review saved. Unresolved faces block Canvas.';
  }

  return (
    <section aria-label='Artwork Face Review'>
      <ContentSectionHeader
        title='Artwork Face Review'
        subtitle='List every face in the artwork. Mark a face approved only if you already have permission to use it.'
        subtitleClassName='whitespace-normal'
      />
      <form
        className='space-y-3 p-3'
        onSubmit={event => {
          event.preventDefault();
          save();
        }}
      >
        <ReleaseArtworkThumb
          src={artworkUrl}
          alt='Release artwork'
          size={192}
        />
        <fieldset disabled={saving} className='space-y-3'>
          <label className='flex items-center gap-2 text-sm'>
            <input
              type='checkbox'
              checked={noFaces}
              onChange={event => {
                setNoFaces(event.target.checked);
                setDirty(true);
              }}
            />
            This Artwork Has No Faces
          </label>
          {noFaces ? null : (
            <>
              {faces.map((face, index) => (
                <fieldset
                  key={face.id}
                  className='flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end'
                >
                  <legend className='sr-only'>Face {index + 1}</legend>
                  <label
                    className='min-w-0 space-y-1 text-sm sm:flex-1'
                    htmlFor={idPrefix + '-' + face.id}
                  >
                    <span>Face Description</span>
                    <Input
                      id={idPrefix + '-' + face.id}
                      required
                      maxLength={120}
                      value={face.label}
                      onChange={event =>
                        updateFace(face.id, { label: event.target.value })
                      }
                    />
                  </label>
                  <label
                    htmlFor={`${idPrefix}-decision-${face.id}`}
                    className='min-w-0 space-y-1 text-sm sm:flex-1'
                  >
                    <span>Decision</span>
                    <Select
                      value={face.decision}
                      onValueChange={value =>
                        updateFace(face.id, {
                          decision: value as ArtworkFace['decision'],
                        })
                      }
                    >
                      <SelectTrigger
                        id={`${idPrefix}-decision-${face.id}`}
                        aria-label='Decision'
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value='pending'>Needs Approval</SelectItem>
                        <SelectItem value='approved'>
                          Permission Obtained
                        </SelectItem>
                        <SelectItem value='swap'>
                          Needs Synthetic Swap
                        </SelectItem>
                        <SelectItem value='remove'>Needs Removal</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  <Button
                    type='button'
                    variant='secondary'
                    size='sm'
                    disabled={faces.length === 1}
                    aria-label={`${removeRowLabel}: Face ${index + 1}`}
                    onClick={() => {
                      setFaces(current =>
                        current.filter(row => row.id !== face.id)
                      );
                      setDirty(true);
                    }}
                  >
                    {removeRowLabel}
                  </Button>
                </fieldset>
              ))}
              <Button
                type='button'
                variant='secondary'
                size='sm'
                disabled={faces.length >= 50}
                onClick={() => {
                  const id = nextId.current++;
                  setFaces(current => [...current, { ...initialFace, id }]);
                  setDirty(true);
                }}
              >
                Add Face
              </Button>
            </>
          )}
          <div>
            <Button type='submit' size='sm'>
              {saving ? 'Saving…' : 'Save Review'}
            </Button>
          </div>
        </fieldset>
        <output className='block min-h-5 text-sm text-secondary-token'>
          {error || (dirty ? 'Unsaved changes.' : status)}
        </output>
      </form>
    </section>
  );
}

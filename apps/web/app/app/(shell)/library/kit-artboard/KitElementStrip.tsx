'use client';

import Image from 'next/image';
import {
  KIT_IMPORT_PURPOSE_LABELS,
  KIT_IMPORT_PURPOSES,
  type KitImportPurpose,
} from '@/lib/kits/import-purpose';
import type { KitCollectionElement } from '@/lib/kits/kit-artboard-types';

/** Pinned kit elements with a one-tap purpose tag (JOV-17677). */
export function KitElementStrip({
  elements,
  onRetag,
}: {
  readonly elements: readonly KitCollectionElement[];
  readonly onRetag: (elementId: string, purpose: KitImportPurpose) => void;
}) {
  if (elements.length === 0) return null;
  return (
    <ul className='flex gap-3 overflow-x-auto pb-1' aria-label='Kit Elements'>
      {elements.map(element => (
        <li
          key={element.id}
          className='w-48 shrink-0 rounded-xl border border-subtle bg-surface-1 p-2'
        >
          <div className='relative mb-2 aspect-square overflow-hidden rounded-lg bg-surface-0'>
            {element.coverUrl && (
              <Image
                unoptimized
                fill
                src={element.coverUrl}
                alt=''
                className='object-cover'
              />
            )}
          </div>
          <p className='truncate text-sm font-medium text-primary-token'>
            {element.name}
          </p>
          <p className='truncate text-xs text-tertiary-token'>
            v{element.version} · locked
          </p>
          <fieldset className='mt-2 flex flex-wrap gap-1'>
            <legend className='sr-only'>{`Purpose of ${element.name}`}</legend>
            {KIT_IMPORT_PURPOSES.map(purpose => (
              <button
                key={purpose}
                type='button'
                aria-pressed={element.importPurpose === purpose}
                onClick={() => onRetag(element.id, purpose)}
                className={
                  element.importPurpose === purpose
                    ? 'rounded-full border border-default bg-surface-0 px-2 py-0.5 text-xs text-primary-token'
                    : 'rounded-full border border-transparent px-2 py-0.5 text-xs text-tertiary-token hover:text-primary-token'
                }
              >
                {KIT_IMPORT_PURPOSE_LABELS[purpose]}
              </button>
            ))}
          </fieldset>
        </li>
      ))}
    </ul>
  );
}

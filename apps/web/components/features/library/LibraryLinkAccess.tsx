'use client';

import { SegmentControl } from '@jovie/ui';

type Visibility = 'visible' | 'hidden';

interface Props {
  readonly value: Visibility;
  readonly disabled?: boolean;
  readonly onValueChange: (value: Visibility) => void;
}

export function LibraryLinkAccess({ value, disabled, onValueChange }: Props) {
  return (
    <div className='flex items-center justify-between gap-2'>
      <span className='text-xs font-medium text-secondary-token'>Link</span>
      <SegmentControl<Visibility>
        variant='drawer'
        size='sm'
        aria-label='Link Access'
        layout='hug'
        semantics='radio'
        value={value}
        onValueChange={onValueChange}
        options={[
          { value: 'hidden', label: 'Private', disabled },
          { value: 'visible', label: 'Public', disabled },
        ]}
      />
    </div>
  );
}

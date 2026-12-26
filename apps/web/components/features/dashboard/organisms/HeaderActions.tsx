'use client';

import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@jovie/ui';
import { Ellipsis } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import { useIsElectronRuntime } from '@/lib/desktop/electron-runtime';

/** Watch the row as well as the window. Pinned rails can narrow it independently. */
export function HeaderActions({ children }: { readonly children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const desktop = useIsElectronRuntime();
  const compact = useBreakpointDown('lg');
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const row = slot.current?.parentElement;
    if (!desktop || !row) return;
    const observer = new ResizeObserver(([entry]) => {
      setNarrow(entry.contentRect.width < 560);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [desktop]);

  return (
    <div
      ref={slot}
      data-shell-primary-action=''
      className='ml-auto flex shrink-0 items-center gap-1 max-sm:[&_button]:h-app-control-sm max-sm:[&_button]:max-h-app-control-sm max-sm:[&_button]:rounded-full max-sm:[&_button]:shadow-none max-sm:[&_button>svg]:h-3.5 max-sm:[&_button>svg]:w-3.5'
    >
      {desktop && (compact || narrow) ? (
        <Popover>
          <PopoverTrigger asChild>
            <IconButton variant='ghost' size='sm' ariaLabel='Page Actions'>
              <Ellipsis aria-hidden='true' />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent align='end' aria-label='Page Actions'>
            <div className='flex flex-wrap items-center gap-2'>{children}</div>
          </PopoverContent>
        </Popover>
      ) : (
        children
      )}
    </div>
  );
}

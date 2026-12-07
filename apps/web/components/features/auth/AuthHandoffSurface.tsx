import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function AuthHandoffSurface({
  heading,
  description,
  announce = false,
  children,
}: Readonly<{
  heading: string;
  description: string;
  announce?: boolean;
  children?: ReactNode;
}>) {
  return (
    <div className='grid min-h-dvh place-items-center bg-base p-6 text-primary-token'>
      <section
        aria-labelledby='auth-handoff-heading'
        className='w-full max-w-sm px-6 py-7 text-center'
      >
        <h1
          id='auth-handoff-heading'
          className='text-balance text-xl font-semibold leading-7'
        >
          {heading}
        </h1>
        <p
          aria-live={announce ? 'polite' : undefined}
          className={cn(
            'mt-3 text-pretty text-sm leading-5 text-secondary-token',
            announce && 'min-h-10'
          )}
        >
          {description}
        </p>
        {children}
      </section>
    </div>
  );
}

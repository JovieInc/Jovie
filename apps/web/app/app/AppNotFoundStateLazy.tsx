'use client';

import dynamic from 'next/dynamic';

/**
 * Loaded only when an address is wrong, so the shell's not-found boundary adds
 * nothing to the first download of every signed-in page.
 */
export const AppNotFoundStateLazy = dynamic(() =>
  import('./AppNotFoundState').then(module => module.AppNotFoundState)
);

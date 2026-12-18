/**
 * Elyx render root (like a Storybook decorator): wraps every code-component
 * render on the Elyx canvas, in `elyx render` and in `elyx code preview`.
 *
 * - Loads the app's real compiled stylesheet (app/globals.css through the
 *   Tailwind pipeline; build with `pnpm --filter @jovie/web elyx:build`).
 * - Forces the `.dark` class the production <html> carries (Jovie is dark-first).
 * - Maps the next/font CSS variables to the font families Elyx loads from
 *   public/fonts, because Elyx does not read @font-face.
 * - Stubs the fetch-era globals Elyx's renderer omits (Request/Response/Headers),
 *   which better-auth's client constructs at module load.
 * - Gives next/link and next/image the `dataset` on <html> that Next reads for
 *   its deployment id, which the Elyx document element lacks.
 * - Provides the Radix tooltip context every tooltip in the app reads, once.
 */

import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import type { CSSProperties, ReactNode } from 'react';
import './.generated/app.css';
import './.generated/marketing.css';

const g = globalThis as Record<string, unknown>;
for (const name of ['Request', 'Response', 'Headers'] as const) {
  if (typeof g[name] === 'undefined') {
    g[name] = class {
      constructor(..._args: unknown[]) {}
    };
  }
}

// Production renders with <html class="dark">; tokens key on :root.dark.
const root = typeof document === 'undefined' ? null : document.documentElement;
root?.classList.add('dark');
if (root && !(root as { dataset?: unknown }).dataset) {
  Object.defineProperty(root, 'dataset', { value: {}, configurable: true });
}

const fontVars = {
  '--font-inter': 'Inter',
  '--font-satoshi': 'Satoshi',
} as CSSProperties;

export function ElyxRoot({
  children,
  colorScheme = 'dark',
}: Readonly<{ children: ReactNode; colorScheme?: 'light' | 'dark' }>) {
  return (
    <div
      className={colorScheme === 'dark' ? 'dark' : undefined}
      style={{ ...fontVars, colorScheme }}
    >
      <TooltipProvider>
        <div className='system-b-marketing bg-base text-primary-token font-sans antialiased'>
          {children}
        </div>
      </TooltipProvider>
    </div>
  );
}

'use client';

import { EmptyState } from '@/components/molecules/EmptyState';
import { PageShell } from '@/components/organisms/PageShell';

/**
 * Placeholder living-canvas root for guided onboarding inside AuthShell (DSC-1).
 * Slice 2 composes step organisms here.
 */
export function SetupShellCanvas() {
  return (
    <PageShell
      data-testid='setup-shell-canvas'
      contentPadding='default'
      scroll='panel'
    >
      <EmptyState
        heading='Set up your profile'
        description='Guided setup opens here. Continue from the steps on this canvas.'
        presentation='quiet'
      />
    </PageShell>
  );
}

import { CompositeField } from '@jovie/ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export const ONBOARDING_TOOL_FIELD_DENSITY = {
  picker: 'mt-3',
  compact: 'mt-2 px-2.5',
} as const;

export type OnboardingToolFieldDensity =
  keyof typeof ONBOARDING_TOOL_FIELD_DENSITY;

interface OnboardingToolFieldProps {
  readonly density: OnboardingToolFieldDensity;
  readonly htmlFor: string;
  readonly children: ReactNode;
  readonly className?: string;
}

export function OnboardingToolField({
  density,
  htmlFor,
  children,
  className,
}: OnboardingToolFieldProps) {
  return (
    <CompositeField
      shape='md'
      size={density === 'picker' ? 'md' : 'sm'}
      surface='field'
      data-slot='onboarding-tool-field'
      data-density={density}
      className={cn(ONBOARDING_TOOL_FIELD_DENSITY[density], className)}
    >
      <label
        htmlFor={htmlFor}
        className='flex min-w-0 flex-1 items-center gap-2'
      >
        {children}
      </label>
    </CompositeField>
  );
}

'use client';

import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { OnboardingProfileBuilderState } from './onboardingProfileRailState';
import {
  ONBOARDING_START_STEPS,
  resolveOnboardingStartStepIndex,
} from './onboardingStartSteps';

export interface OnboardingStartStepRailProps {
  readonly state: OnboardingProfileBuilderState;
  readonly className?: string;
}

/**
 * A stable progress rail: the current step is named and numbered, and a
 * completed step never changes the width of its neighboring controls.
 */
export function OnboardingStartStepRail({
  state,
  className,
}: OnboardingStartStepRailProps) {
  const activeIndex = resolveOnboardingStartStepIndex(state);
  const activeStep = ONBOARDING_START_STEPS[activeIndex];

  return (
    <div
      className={cn('system-b-onboarding-step-rail', className)}
      data-testid='onboarding-start-step-rail'
      data-active-step={activeStep?.id}
    >
      <ol
        className='system-b-onboarding-step-rail-list'
        aria-label='Getting Started'
      >
        {ONBOARDING_START_STEPS.map((step, index) => {
          const status =
            index < activeIndex
              ? 'done'
              : index === activeIndex
                ? 'active'
                : 'upcoming';
          return (
            <li
              key={step.id}
              className='system-b-onboarding-step-rail-item'
              data-status={status}
              aria-current={status === 'active' ? 'step' : undefined}
              data-testid={`onboarding-start-step-${step.id}`}
            >
              <span
                className='system-b-onboarding-step-rail-number tabular-nums'
                aria-hidden='true'
              >
                {status === 'done' ? <Check className='h-3 w-3' /> : index + 1}
              </span>
              <span className='system-b-onboarding-step-rail-label'>
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      <div className='system-b-onboarding-step-rail-panel'>
        <p
          className='system-b-onboarding-step-rail-hint text-balance'
          data-testid='onboarding-start-step-panel'
        >
          {activeStep?.hint}
        </p>
      </div>
    </div>
  );
}

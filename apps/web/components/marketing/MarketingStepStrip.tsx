import type { ReactNode } from 'react';

export interface MarketingStepStripStep {
  readonly title: string;
  readonly description: string;
}

export interface MarketingStepStripProps {
  readonly steps: readonly MarketingStepStripStep[];
  readonly stepTitleClassName: string;
  readonly stepLabel?: (index: number) => ReactNode;
}

/** Three-column step strip: a ruled article per step with title and body. */
export function MarketingStepStrip({
  steps,
  stepTitleClassName,
  stepLabel,
}: Readonly<MarketingStepStripProps>) {
  return (
    <div className='mt-12 grid gap-8 md:grid-cols-3'>
      {steps.map((step, index) => (
        <article key={step.title} className='border-t border-subtle pt-5'>
          {stepLabel ? (
            <p className='font-mono text-xs text-tertiary-token'>
              {stepLabel(index)}
            </p>
          ) : null}
          <h3 className={stepTitleClassName}>{step.title}</h3>
          <p className='mt-2 text-sm leading-6 text-secondary-token'>
            {step.description}
          </p>
        </article>
      ))}
    </div>
  );
}

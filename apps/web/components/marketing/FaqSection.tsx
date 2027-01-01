// @coverage-via apps/web/tests/unit/marketing/component-registry.test.ts
import { MARKETING_PEN_CONTRACT_IDS } from '@/data/marketing/penContracts';
import { cn } from '@/lib/utils';
import { ClientFaqAccordion } from './ClientFaqAccordion';

interface FaqItem {
  readonly question: string;
  readonly answer: string;
}

interface FaqSectionProps {
  readonly sectionVariant?: string;
  readonly items: readonly FaqItem[];
  readonly className?: string;
  readonly headingClassName?: string;
  readonly heading?: string;
  readonly analyticsEventName?: string;
  readonly analyticsProperties?: Record<string, string | number | boolean>;
  /**
   * `accordion` (default) collapses answers. `static` keeps every answer
   * visible for SEO/AEO pages that must not hide answers in disclosure UI
   * (JOV-18212).
   */
  readonly disclosure?: 'accordion' | 'static';
}

export function FaqSection({
  items,
  sectionVariant,
  className,
  headingClassName,
  heading = 'Frequently Asked Questions',
  analyticsEventName,
  analyticsProperties,
  disclosure = 'accordion',
}: FaqSectionProps) {
  return (
    <section
      data-marketing-section='faq'
      data-testid={sectionVariant ? 'marketing-section-faq' : undefined}
      data-marketing-owner={
        sectionVariant
          ? 'apps/web/components/marketing/FaqSection.tsx'
          : undefined
      }
      data-marketing-variant={sectionVariant}
      data-faq-disclosure={disclosure}
      data-pen-contract={MARKETING_PEN_CONTRACT_IDS.section.faq}
      data-layout-contract={
        disclosure === 'static'
          ? 'visible-faq-answers'
          : 'bounded-local-disclosure'
      }
      className={cn(
        'faq-section',
        className ?? 'mx-auto w-full max-w-190 px-6 pb-24 sm:px-8 lg:px-10'
      )}
    >
      <h2
        data-wrap='editorial-title'
        className={cn(
          'faq-section__heading',
          headingClassName ??
            'system-b-marketing-section-heading text-primary-token'
        )}
      >
        {heading}
      </h2>
      {disclosure === 'static' ? (
        <div className='faq-static mt-10 border-y border-border-primary'>
          {items.map((item, index) => (
            <div
              key={item.question}
              id={`faq-${index + 1}`}
              className='faq-static__item border-b border-border-primary py-6 last:border-b-0'
            >
              <h3 className='text-lg font-semibold leading-snug tracking-[-0.018em] text-primary-token'>
                {item.question}
              </h3>
              <p className='mt-3 max-w-prose text-base leading-7 text-secondary-token'>
                {item.answer}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <ClientFaqAccordion
          items={items}
          analyticsEventName={analyticsEventName}
          analyticsProperties={analyticsProperties}
        />
      )}
    </section>
  );
}

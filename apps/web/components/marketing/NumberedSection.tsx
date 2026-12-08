import { cn } from '@/lib/utils';
import { FeatureAccordion } from './FeatureAccordion';
import { MarketingContainer } from './MarketingContainer';

export interface SubItem {
  readonly number: string;
  readonly title: string;
  readonly description: string;
}

export interface NumberedSectionProps {
  readonly sectionNumber: string;
  readonly sectionTitle: string;
  readonly heading: string;
  readonly description: string;
  readonly children: React.ReactNode;
  readonly subItems?: SubItem[];
  readonly id?: string;
  readonly className?: string;
}

/**
 * Linear-style numbered section with section label, heading,
 * description, visual content area, and expandable sub-items.
 *
 * Mirrors Linear's "1.0 Intake →" pattern.
 */
export function NumberedSection({
  sectionNumber,
  sectionTitle,
  heading,
  description,
  children,
  subItems,
  id,
  className,
}: NumberedSectionProps) {
  return (
    <section id={id} className={cn('section-spacing-linear', className)}>
      <MarketingContainer width='landing'>
        <div className='homepage-section-shell'>
          <div className='reveal-on-scroll'>
            <div className='mb-7 flex items-center gap-3'>
              <span className='section-number-label'>{sectionNumber}</span>
              <span className='section-title-link'>{sectionTitle} →</span>
            </div>
          </div>

          <div className='homepage-section-intro reveal-on-scroll'>
            <div>
              <h2 className='marketing-h2-linear max-w-[12ch] text-primary-token line-clamp-2'>
                {heading}
              </h2>
            </div>

            <div className='homepage-section-copy'>
              <p className='marketing-lead-linear text-secondary-token'>
                {description}
              </p>
            </div>
          </div>

          <div
            className='homepage-section-stack reveal-on-scroll'
            data-delay='80'
          >
            {children}
          </div>

          {subItems?.length === 1 ? (
            <div className='reveal-on-scroll mt-8 lg:mt-10' data-delay='160'>
              <div className='space-y-2 text-app text-secondary-token'>
                <div className='flex items-baseline gap-2'>
                  <span className='section-number-label'>
                    {subItems[0].number}
                  </span>
                  <span className='font-medium text-primary-token'>
                    {subItems[0].title}
                  </span>
                </div>
                <p className='max-w-prose leading-relaxed text-tertiary-token'>
                  {subItems[0].description}
                </p>
              </div>
            </div>
          ) : null}
          {subItems && subItems.length >= 2 ? (
            <div className='reveal-on-scroll mt-8 lg:mt-10' data-delay='160'>
              <FeatureAccordion items={subItems} />
            </div>
          ) : null}
        </div>
      </MarketingContainer>
    </section>
  );
}

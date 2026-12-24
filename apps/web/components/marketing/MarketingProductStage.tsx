import { cn } from '@/lib/utils';
import './MarketingProductStage.css';

export interface MarketingProductStageProps {
  /** Test id on the framed product surface. */
  readonly testId?: string;
  /**
   * crop: the product runs under the fade at the stage foot (feature pages).
   * contain: the product sits centred and clear of the fade (live demos whose
   * controls must stay reachable).
   */
  readonly fit?: 'crop' | 'contain';
  /**
   * phone: the product is a phone-shaped card; on mobile it sits higher in
   * the stage (--marketing-phone-stage-lift) so more of its screen shows in
   * the first viewport. The stage box itself does not move.
   */
  readonly subject?: 'panel' | 'phone';
  readonly className?: string;
  readonly children: React.ReactNode;
}

/**
 * One full-width stage under a centred hero: the live product component,
 * large, on a 1px edge, fading to the page at its foot, with one soft ion
 * light behind its top edge. No other glow or frame chrome.
 */
export function MarketingProductStage({
  testId,
  fit = 'crop',
  subject = 'panel',
  className,
  children,
}: Readonly<MarketingProductStageProps>) {
  return (
    <div
      className={cn('marketing-product-stage', className)}
      data-stage-fit={fit}
      data-stage-subject={subject}
    >
      <div aria-hidden='true' className='marketing-product-stage__light' />
      <div
        data-testid={testId}
        className='marketing-product-stage__frame marketing-rounded-frame border border-white/10 bg-surface-0'
      >
        <div className='marketing-product-stage__content'>{children}</div>
      </div>
    </div>
  );
}

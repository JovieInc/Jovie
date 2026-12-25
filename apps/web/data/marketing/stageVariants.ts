import type { MarketingVariant } from './sections';

/** Words over one whole product picture (JOV-17949). */
export const SINGLE_STAGE_GALLERY: MarketingVariant = {
  id: 'single-stage',
  layout: 'contained',
  media: 'screenshot',
  alignment: 'left',
  chooseWhen:
    'explicit source-owned gallery that proves itself with one whole product render; no automatic selection',
  exemplar: { route: '/artist-profiles', section: 'product-examples' },
  status: 'active',
};

export const STACKED_CAPTURE_DEMO: MarketingVariant = {
  id: 'stacked-demo',
  layout: 'contained',
  media: 'phone',
  alignment: 'left',
  chooseWhen:
    'explicit source-owned capture demo with the sign-up sheet on one stage under the words; no automatic selection',
  exemplar: { route: '/artist-profiles', section: 'capture' },
  status: 'active',
};

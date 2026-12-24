import type { MarketingVariant } from './sections';

/** Centred words over one whole product picture (JOV-17949). */
export const SINGLE_STAGE_GALLERY: MarketingVariant = {
  id: 'single-stage',
  layout: 'centered',
  media: 'screenshot',
  alignment: 'centered',
  chooseWhen:
    'explicit source-owned gallery that proves itself with one whole product render; no automatic selection',
  exemplar: { route: '/artist-profiles', section: 'product-examples' },
  status: 'active',
};

export const CENTERED_CAPTURE_DEMO: MarketingVariant = {
  id: 'centered-demo',
  layout: 'centered',
  media: 'phone',
  alignment: 'centered',
  chooseWhen:
    'explicit source-owned capture demo with the sign-up sheet centred under the words; no automatic selection',
  exemplar: { route: '/artist-profiles', section: 'capture' },
  status: 'active',
};

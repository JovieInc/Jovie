import type {
  BrandPack,
  CampaignBrief,
  CampaignButton,
  PageSection,
} from './types';
import { assertValidBrief } from './validate';

/** A serialisable page model a site renders with its own components. */
export interface CampaignPage {
  readonly id: string;
  readonly brand: string;
  readonly headline: string;
  readonly headlineLines: readonly string[];
  readonly sections: readonly PageSection[];
  readonly button: CampaignButton;
  readonly accent: string;
}

export function renderPage(
  brief: CampaignBrief,
  pack: BrandPack
): CampaignPage {
  assertValidBrief(brief, pack);
  return {
    id: brief.id,
    brand: pack.name,
    headline: brief.headline.join(' '),
    headlineLines: [...brief.headline],
    sections: brief.page.sections.map(section => ({ ...section })),
    button: { ...pack.button },
    accent: pack.accent,
  };
}

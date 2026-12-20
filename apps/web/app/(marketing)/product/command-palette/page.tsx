import type { Metadata } from 'next';
import { COMMAND_PALETTE_COPY } from '@/data/commandPaletteCopy';
import { buildMarketingMetadata } from '@/data/marketing/marketingMetadata';
import { COMMAND_PALETTE_SEO } from '@/data/marketing/routeSeo';
import { buildSoftwareSchema } from '@/lib/constants/schemas';
import { CommandPaletteLanding } from './CommandPaletteLanding';

export const metadata: Metadata = buildMarketingMetadata(COMMAND_PALETTE_SEO);

const COMMAND_PALETTE_SCHEMA = buildSoftwareSchema(
  COMMAND_PALETTE_COPY.seo.description
);

export default function CommandPalettePage() {
  return (
    <>
      <script type='application/ld+json'>{COMMAND_PALETTE_SCHEMA}</script>
      <CommandPaletteLanding />
    </>
  );
}

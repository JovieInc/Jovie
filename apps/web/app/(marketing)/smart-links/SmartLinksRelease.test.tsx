import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARKETING_FEATURE_HERO_BACKDROPS } from '@/components/marketing/MarketingFeatureHeroBackdrop';
import { SMART_LINKS_RELEASES } from './SmartLinksRelease';

const PUBLIC = join(__dirname, '../../../public');

describe('SMART_LINKS_RELEASES', () => {
  it.each(SMART_LINKS_RELEASES)(
    '$title has a baked backdrop derived from its own cover',
    release => {
      expect(MARKETING_FEATURE_HERO_BACKDROPS).toContain(release.backdrop);
      const sidecar = JSON.parse(
        readFileSync(
          join(
            PUBLIC,
            `img/demo-artists/ivo-lindqvist/backdrops/${release.backdrop}.webp.meta.json`
          ),
          'utf8'
        )
      );
      expect(`/${sidecar.derivedFrom.replace(/^public\//, '')}`).toBe(
        release.art
      );
    }
  );
});

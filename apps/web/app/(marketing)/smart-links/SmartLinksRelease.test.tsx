import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SMART_LINKS_RELEASE } from './SmartLinksRelease';
import {
  SMART_LINKS_CLOSING_COVER,
  SMART_LINKS_LATER_LINK,
} from './smartLinksDemoReleases';

const PUBLIC = join(__dirname, '../../../public');

describe('SMART_LINKS_RELEASE', () => {
  it('is the lead release the hero dial opens', () => {
    expect(SMART_LINKS_RELEASE.title).toBe(SMART_LINKS_LATER_LINK.title);
    expect(SMART_LINKS_RELEASE.art).toBe(SMART_LINKS_LATER_LINK.art);
  });

  it('closes on a baked backdrop derived from its own cover', () => {
    const sidecar = JSON.parse(
      readFileSync(
        join(PUBLIC, `${SMART_LINKS_CLOSING_COVER}.meta.json`),
        'utf8'
      )
    );
    expect(`/${sidecar.derivedFrom.replace(/^public\//, '')}`).toBe(
      SMART_LINKS_RELEASE.art
    );
  });
});

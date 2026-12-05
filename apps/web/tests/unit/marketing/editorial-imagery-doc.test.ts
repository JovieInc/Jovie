import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(__dirname, '../../../../..');
const read = (file: string) => readFileSync(path.join(repoRoot, file), 'utf8');

describe('art direction bible is the one source for imagery rejects', () => {
  const bible = read('docs/marketing/ART_DIRECTION_BIBLE.md').toLowerCase();

  it('carries every founder hard-ban and required negative', () => {
    for (const term of [
      'women only',
      'pantyhose',
      'cobblestones',
      'burnt grass',
      'red hat',
      'gold',
      'tattoos',
      'dyed',
      'daylight-matched',
      'hue-masked, never global desaturation',
      'skin balance',
      'never average',
      'shot scale',
      'high-waisted',
      'ultra-low-rise',
      'deliberately baggy',
      'group balance',
      'suit the weather',
      'abstract only',
      'never pulled down',
      'focus zones',
      'no side profiles',
      'mood only',
      '2.40:1 band',
      'no men',
      'no recognisable faces',
    ]) {
      expect(bible, term).toContain(term);
    }
  });

  it('is linked from the imagery doc and the marketing canon', () => {
    expect(read('docs/marketing/IMAGERY.md')).toContain(
      'ART_DIRECTION_BIBLE.md'
    );
    expect(read('canon/MARKETING.md')).toContain('ART_DIRECTION_BIBLE.md');
  });
});

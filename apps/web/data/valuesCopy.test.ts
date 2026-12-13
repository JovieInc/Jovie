import { describe, expect, it } from 'vitest';
import { VALUES_COPY } from './valuesCopy';

const COMPANY_SELF_FOCUS = [
  /how we build jovie/i,
  /company values/i,
  /operating principles/i,
  /how jovie (?:ships|makes|builds)/i,
] as const;

describe('valuesCopy creator-outcome contract (JOV-17100)', () => {
  it('frames copy around creator outcomes, not company introspection', () => {
    const corpus = [
      VALUES_COPY.headline,
      VALUES_COPY.intro,
      VALUES_COPY.metadataDescription,
      VALUES_COPY.openGraphDescription,
      ...VALUES_COPY.items.flatMap(item => [item.title, item.detail]),
    ].join('\n');

    for (const pattern of COMPANY_SELF_FOCUS) {
      expect(corpus).not.toMatch(pattern);
    }
    expect(VALUES_COPY.intro.toLowerCase()).toContain('creators successful');
    expect(VALUES_COPY.items.length).toBeGreaterThanOrEqual(5);
  });

  it('links into product proof paths instead of a values echo chamber', () => {
    const hrefs = VALUES_COPY.related.links.map(link => link.href);
    expect(hrefs).toContain('/artist-profiles'); // music-specific gallery route; labels stay shared-scope neutral
    expect(hrefs).toContain('/product');
    expect(VALUES_COPY.related.links.map(link => link.label)).not.toContain(
      'Values'
    );
  });
});

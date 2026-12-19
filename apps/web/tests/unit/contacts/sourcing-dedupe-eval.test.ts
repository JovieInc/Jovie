import { describe, expect, it } from 'vitest';
import {
  prepareSourcedPeople,
  type SourcedPersonInput,
} from '@/lib/contacts/sourcing';
import {
  KNOWN_MERGES,
  KNOWN_NON_MERGES,
  person,
} from '@/tests/fixtures/contacts/sourcing-dedupe-cases';

describe('sourced people dedupe eval (JOV-17532)', () => {
  it.each(KNOWN_MERGES)('merges: $name', ({ a, b }) => {
    const { people, rejected } = prepareSourcedPeople([a, b]);
    expect(rejected).toEqual([]);
    expect(people).toHaveLength(1);
  });

  it.each(KNOWN_NON_MERGES)('keeps apart: $name', ({ a, b }) => {
    const { people, rejected } = prepareSourcedPeople([a, b]);
    expect(rejected).toEqual([]);
    expect(people).toHaveLength(2);
  });

  it('unions tags and keeps the first identity values on merge', () => {
    const { people } = prepareSourcedPeople([
      person({ email: 'mira@example.com', displayName: 'Mira Example' }),
      person({
        email: 'MIRA@example.com',
        displayName: 'Other Name',
        handle: 'mira',
        purposeTags: ['Launch', 'feature:smart-links'],
        sourceTags: ['bookface'],
        lastInteractionAt: '2026-01-02T00:00:00.000Z',
      }),
    ]);
    expect(people).toEqual([
      {
        dedupeKey: 'email:mira@example.com',
        emailNormalized: 'mira@example.com',
        primaryHandle: 'mira',
        displayName: 'Mira Example',
        purposeTags: ['feature:smart-links', 'fundraising', 'launch'],
        sourceTags: ['agent:test', 'bookface'],
        segment: 'network',
        lastInteractionAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ]);
  });

  it('puts customers in the customer segment and everyone else in network', () => {
    const { people } = prepareSourcedPeople([
      person({ email: 'buyer@example.com', purposeTags: ['customer'] }),
      person({ email: 'angel@example.com' }),
    ]);
    expect(people.map(p => p.segment)).toEqual(['customer', 'network']);
  });

  it('rejects untagged, unknown-tag and identity-less people', () => {
    const { people, rejected } = prepareSourcedPeople([
      person({ email: 'a@example.com', purposeTags: [] }),
      person({ email: 'b@example.com', sourceTags: ['linkedin-scrape'] }),
      person({ displayName: 'No Identity' }),
      person({ email: 'c@example.com', lastInteractionAt: 'not a date' }),
      null as unknown as SourcedPersonInput,
      person({ email: 'ok@example.com' }),
    ]);
    expect(rejected).toEqual([
      { index: 0, reason: 'invalid_purpose_tags' },
      { index: 1, reason: 'invalid_source_tags' },
      { index: 2, reason: 'missing_identity' },
      { index: 3, reason: 'invalid_field' },
      { index: 4, reason: 'invalid_field' },
    ]);
    expect(people.map(p => p.dedupeKey)).toEqual(['email:ok@example.com']);
  });
});

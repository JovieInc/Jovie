import { describe, expect, it } from 'vitest';
import {
  prepareSourcedPeople,
  type SourcedPersonInput,
} from '@/lib/contacts/sourcing';

// Synthetic people only (example.com, invented names). Each wrong merge or
// wrong split found in an import becomes a case here (CRM charter JOV-17531).
const tag = { purposeTags: ['fundraising'], sourceTags: ['agent:test'] };
const person = (o: Partial<SourcedPersonInput>): SourcedPersonInput => ({
  ...tag,
  ...o,
});

const KNOWN_MERGES: {
  name: string;
  a: SourcedPersonInput;
  b: SourcedPersonInput;
}[] = [
  {
    name: 'email case and whitespace',
    a: person({ email: 'Ada.Vale@Example.com' }),
    b: person({ email: '  ada.vale@example.com ' }),
  },
  {
    name: 'handle with @ and trailing slash',
    a: person({ handle: '@quill_fern' }),
    b: person({ handle: 'Quill_Fern/' }),
  },
  {
    name: 'email wins over differing handles',
    a: person({ email: 'rook@example.com', handle: 'rook-one' }),
    b: person({ email: 'ROOK@example.com', handle: 'rook-two' }),
  },
  {
    name: 'same person, different purpose and source',
    a: person({ email: 'mira@example.com' }),
    b: person({
      email: 'mira@example.com',
      purposeTags: ['launch'],
      sourceTags: ['bookface'],
    }),
  },
];

const KNOWN_NON_MERGES: {
  name: string;
  a: SourcedPersonInput;
  b: SourcedPersonInput;
}[] = [
  {
    name: 'same display name, different emails',
    a: person({ displayName: 'Sam Example', email: 'sam1@example.com' }),
    b: person({ displayName: 'Sam Example', email: 'sam2@example.com' }),
  },
  {
    name: 'plus-address is a different mailbox key',
    a: person({ email: 'lee@example.com' }),
    b: person({ email: 'lee+vc@example.com' }),
  },
  {
    name: 'same handle, different emails',
    a: person({ email: 'kai@example.com', handle: 'kai' }),
    b: person({ email: 'kai@example.org', handle: 'kai' }),
  },
  {
    name: 'email-only vs handle-only stay separate under the current key',
    a: person({ email: 'noor@example.com' }),
    b: person({ handle: 'noor' }),
  },
];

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

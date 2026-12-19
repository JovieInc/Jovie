import type { SourcedPersonInput } from '@/lib/contacts/sourcing';

// Synthetic people only (example.com, invented names). Each wrong merge or
// wrong split found in an import becomes a case here (CRM charter JOV-17531).
// The pure eval and the import route both run these cases.
const tag = { purposeTags: ['fundraising'], sourceTags: ['agent:test'] };
export const person = (o: Partial<SourcedPersonInput>): SourcedPersonInput => ({
  ...tag,
  ...o,
});

export interface DedupeCase {
  name: string;
  a: SourcedPersonInput;
  b: SourcedPersonInput;
}

export const KNOWN_MERGES: DedupeCase[] = [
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

export const KNOWN_NON_MERGES: DedupeCase[] = [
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

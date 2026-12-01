import { describe, expect, it } from 'vitest';
import { existingRelationshipHold } from './existing-relationships';
import { collectRepresentation } from './management-filter';
import {
  relationshipBatchInput,
  updateRelationshipBatch,
} from './relationship-batch';

const owner = { address: 'tim@jov.ie' };
const representative = {
  address: 'agent@orbit.example',
  name: 'Orbit Records',
};
const lead = {
  displayName: 'Lunar Signal',
  handle: '@LunarSignal',
  bio: 'Management: Orbit MGMT | Booking: Lunar Agency\nPublished by Horizon Music',
  contactEmail: 'booking@orbit.example',
  labels: ['Orbit Records'],
};
type Message = Parameters<
  typeof updateRelationshipBatch
>[0]['threads'][number]['messages'][number];

const exchange: Message[] = [
  { date: '2026-10-01', from: owner, to: [representative] },
  { date: '2026-10-03', from: representative, to: [owner] },
];

function batch(messages = exchange, candidate = lead) {
  return relationshipBatchInput.parse({
    date: '2026-11-21',
    checkedMailboxes: ['t@timwhite.co', 'tim@jov.ie'],
    leads: [candidate],
    threads: [{ mailbox: owner.address, id: 'thread123', messages }],
  });
}

describe('outreach relationship batch', () => {
  it('collects public management, booking, publishing and Spotify label credits', () => {
    expect(collectRepresentation(lead)).toEqual({
      credits: [
        { role: 'management', name: 'Orbit MGMT' },
        { role: 'booking', name: 'Lunar Agency' },
        { role: 'publisher', name: 'Horizon Music' },
        { role: 'label', name: 'Orbit Records' },
      ],
      contactDomain: 'orbit.example',
    });
    expect(
      collectRepresentation({ bio: 'Booking: contact@orbit.example' }).credits
    ).toEqual([]);
    expect(
      collectRepresentation({ bio: 'Represented by Lunar Agency' }).credits
    ).toEqual([{ role: 'management', name: 'Lunar Agency' }]);
  });

  it.each([
    [
      'label',
      { ...lead, contactEmail: 'booking@different.example' },
      representative,
    ],
    ['domain', lead, { ...representative, name: 'Different Name' }],
    [
      'handle',
      { ...lead, labels: [], contactEmail: 'booking@different.example' },
      {
        address: 'lunarsignal@personal.example',
      },
    ],
    [
      'artist name',
      lead,
      { address: 'music@personal.example', name: 'Lunar Signal' },
    ],
    [
      'publisher',
      lead,
      { address: 'staff@publisher.example', name: 'Horizon Music' },
    ],
  ])(
    'writes a deduplicated artist hold from a matching %s',
    (_source, candidate, person) => {
      const input = batch(
        [
          { ...exchange[0], to: [person] },
          { ...exchange[1], from: person },
        ],
        candidate
      );
      const artists = updateRelationshipBatch(input, []);
      expect(artists).toEqual([
        {
          name: 'Lunar Signal',
          handles: ['lunarsignal'],
          reason:
            'Existing relationship: Tim exchanged email with the artist or their representation',
          addedAt: '2026-11-21',
          evidence: {
            threadUrl: 'https://mail.google.com/mail/#all/thread123',
            date: '2026-10-03',
          },
        },
      ]);
      expect(updateRelationshipBatch(input, artists)).toEqual(artists);
      expect(
        existingRelationshipHold(
          { displayName: null, handle: 'lunarsignal' },
          { artists, contacts: [], organizations: [] }
        )
      ).toMatchObject({ held: true, reason: artists[0].reason });
    }
  );

  it('requires a completed search for each of Tim’s mailboxes', () => {
    expect(
      relationshipBatchInput.safeParse({
        ...batch(),
        checkedMailboxes: [owner.address, owner.address],
      }).success
    ).toBe(false);
  });

  it('rejects one-way mail, mismatched reply participants and shared provider domains', () => {
    expect(updateRelationshipBatch(batch(exchange.slice(1)), [])).toEqual([]);
    const differentSender = {
      address: 'another@orbit.example',
      name: 'Orbit Records',
    };
    expect(
      updateRelationshipBatch(
        batch([exchange[0], { ...exchange[1], from: differentSender }]),
        []
      )
    ).toEqual([]);
    const stranger = { address: 'someone@gmail.com', name: 'Other Artist' };
    expect(
      updateRelationshipBatch(
        batch(
          [
            { ...exchange[0], to: [stranger] },
            { ...exchange[1], from: stranger },
          ],
          { ...lead, contactEmail: 'lunar.booking@gmail.com' }
        ),
        []
      )
    ).toEqual([]);
  });
});

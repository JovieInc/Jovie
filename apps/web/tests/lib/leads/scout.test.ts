import { describe, expect, it } from 'vitest';
import {
  applyScoutAction,
  draftBlocks,
  emptyReview,
  MOMENTUM,
  pickHold,
  type ScoutCommand,
  type ScoutFact,
  type ScoutReview,
  type ScoutSource,
  SPENDING,
  scoutCommand,
  scoutScore,
} from '@/lib/leads/scout';

const now = new Date('2026-12-27T23:59:59Z');
const today = '2026-12-27';
const clear = { represented: false, relationship: false, badAddress: false };
const source: ScoutSource = {
  url: 'https://evidence.example.jp/tour',
  date: today,
  status: 'confirmed',
};
const eligible: ScoutReview = {
  ...emptyReview(),
  checks: {
    adult: 'yes',
    proof: source,
    unrepresented: 'yes',
    unrelated: 'yes',
    address: 'yes',
  },
};
const note = {
  type: 'draft',
  text: 'I liked the percussion on Glass Meadow.',
} as const;
const leadId = '7cc3db9d-6315-487d-ab66-c4cdb6c9531c';
const identity = 'a'.repeat(64);
const command = (action: ScoutCommand['action'], revision = 0) =>
  scoutCommand.parse({ leadId, identity, revision, action });

function apply(review: ScoutReview, action: ScoutCommand['action']) {
  const result = applyScoutAction(
    review,
    command(action, review.revision),
    clear,
    now
  );
  if ('error' in result) throw new Error(result.error);
  return result;
}

describe('staff scout', () => {
  it('credits each confirmed fact once without a streaming profile', () => {
    const facts = Object.keys({ ...SPENDING, ...MOMENTUM }).map(key => ({
      key: key as ScoutFact['key'],
      source,
    }));
    expect(scoutScore([...facts, ...facts], today)).toEqual({
      spending: 5,
      momentum: 5,
    });
    expect(scoutScore(facts, '2027-01-01')).toEqual({
      spending: 5,
      momentum: 4,
    });
    expect(scoutScore([], today)).toEqual({ spending: 0, momentum: 0 });
  });

  it.each(['dead', 'unknown'] as const)(
    'gives no point or age clearance for a %s source',
    status => {
      const proof = { ...source, status };
      expect(
        scoutScore([{ key: 'paidTool', source: proof }], today).spending
      ).toBe(0);
      const review = { ...eligible, checks: { ...eligible.checks, proof } };
      expect(
        applyScoutAction(review, command(note), clear, now)
      ).toHaveProperty('error');
    }
  );

  const privateSource = new URL('https://news.example.org');
  privateSource.username = 'alias';
  privateSource.password = 'pass';
  it.each([
    '',
    'javascript:void(0)',
    'https://127.1',
    'https://studio.local',
    privateSource.href,
  ])('refuses a nonpublic source: %s', url => {
    expect(() =>
      command({
        type: 'fact',
        fact: { key: 'site', source: { ...source, url } },
      })
    ).toThrow();
  });

  it('rejects unsourced, undated, future and invented signals', () => {
    for (const item of [
      { key: 'site' },
      { key: 'site', source: { ...source, date: '' } },
      { key: 'freeTool', source },
    ]) {
      expect(
        scoutCommand.safeParse({
          leadId,
          identity,
          revision: 0,
          action: { type: 'fact', fact: item },
        }).success
      ).toBe(false);
    }
    expect(() =>
      apply(eligible, {
        type: 'fact',
        fact: { key: 'site', source: { ...source, date: '2027-01-01' } },
      })
    ).toThrow(/date/);
  });

  it('preserves draft-time scores when evidence changes and rejects score edits', () => {
    const original = apply(eligible, {
      type: 'fact',
      fact: { key: 'paidTool', source },
    });
    const locked = apply(original, note);
    const updated = apply(locked, {
      type: 'fact',
      fact: { key: 'dates', source },
    });
    expect(updated.lastDraft).toEqual({
      text: note.text,
      at: now.toISOString(),
      score: { spending: 1, momentum: 0 },
    });
    expect(scoutScore(updated.facts, today)).toEqual({
      spending: 1,
      momentum: 1,
    });
    expect(
      scoutCommand.safeParse({
        ...command(note),
        action: { ...note, score: { spending: 5 } },
      }).success
    ).toBe(false);
    expect(
      scoutCommand.safeParse({ ...command(note), lastDraft: null }).success
    ).toBe(false);
    expect(applyScoutAction(updated, command(note), clear, now)).toHaveProperty(
      'error'
    );
  });

  it('keeps the first reservation through day 30 after the end, even when left out', () => {
    const first = apply(eligible, {
      type: 'pick',
      pick: { purpose: 'Song test', endsOn: '2027-01-01' },
    });
    const second = command({
      type: 'pick',
      pick: { purpose: 'Playlist', endsOn: '2027-03-01' },
    });
    expect(applyScoutAction(first, second, clear, now)).toEqual({
      error: 'Picked for Song test through 2027-01-31 (UTC).',
    });
    expect(
      pickHold(
        apply(first, { type: 'exclude', excluded: true }).pick,
        '2027-01-31'
      )
    ).toBeTruthy();
    expect(
      applyScoutAction(
        first,
        { ...second, revision: 1 },
        clear,
        new Date('2027-02-01T00:00:00Z')
      )
    ).toMatchObject({
      pick: second.action.type === 'pick' ? second.action.pick : null,
    });
  });

  it.each(['adult', 'unrepresented', 'unrelated', 'address'] as const)(
    'fails closed on negative and uncertain %s',
    key => {
      for (const answer of ['no', 'unknown']) {
        const review = {
          ...eligible,
          checks: { ...eligible.checks, [key]: answer },
        };
        expect(
          applyScoutAction(review, command(note), clear, now)
        ).toHaveProperty('error');
      }
    }
  );

  it('requires age proof, honors independent holds and cannot draft for an excluded artist', () => {
    expect(draftBlocks(emptyReview(), clear, today)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(
      draftBlocks(
        { ...eligible, checks: { ...eligible.checks, proof: null } },
        clear,
        today
      )[0]
    ).toBe(true);
    for (const key of Object.keys(clear)) {
      expect(
        applyScoutAction(
          eligible,
          command(note),
          { ...clear, [key]: true },
          now
        )
      ).toHaveProperty('error');
    }
    expect(() => apply({ ...eligible, excluded: true }, note)).toThrow(
      /left out/
    );
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  fixtureDraft,
  HOLDS,
  NOW,
  RUN,
  SOCIAL_DRAFT,
} from './__tests__/release-draft.fixtures';
import { isDecisionDefaultAllowed, isValidApprovalContent } from './contract';
import {
  isDraftedBeforeChecks,
  projectReleaseDraft,
  RELEASE_DRAFT_CHECKS_STARTED_AT,
} from './release-draft';
import {
  parseReleaseDraftSourceRef,
  releaseDraftPayloadSchema,
  releaseDraftSteps,
} from './release-draft-item';

function project(
  draft = fixtureDraft(),
  extra: Partial<Parameters<typeof projectReleaseDraft>[0]> = {}
) {
  return projectReleaseDraft({
    runId: RUN,
    releaseTitle: 'Fixture Song',
    draft,
    precheckHold: null,
    approxRecipients: 42,
    now: NOW,
    ...extra,
  });
}

describe('release draft inbox item', () => {
  it('shows the full body, the channel and an approximate audience', () => {
    const item = project();
    const payload = releaseDraftPayloadSchema.parse(item.payload);
    expect(payload.body).toBe(fixtureDraft().body);
    expect(payload.channel).toBe('sms');
    expect(payload.approxRecipients).toBe(42);
    expect(item.facts).toEqual([
      'Goes to about 42 fans who agreed to get texts.',
    ]);
    expect(payload.hold).toBeNull();
    expect(releaseDraftSteps(payload.hold)).toEqual([
      'approve',
      'edit',
      'reject',
    ]);
  });

  it('never defaults an answer and needs an explicit send for a fan text', () => {
    const item = project();
    expect(item.risk).toBe('outbound');
    expect(item.decisionDefault).toBeNull();
    expect(
      isDecisionDefaultAllowed('outbound', {
        decision: 'approve',
        summary: 'Send it',
        deadline: '2026-12-29T00:00:00.000Z',
      })
    ).toBe(false);
    expect(item.requestedSchema).toMatchObject({
      required: ['confirm'],
      properties: { confirm: { enum: ['send'] } },
    });
    const requested = item.requestedSchema ?? null;
    expect(isValidApprovalContent(requested, null)).toBe(false);
    expect(isValidApprovalContent(requested, { confirm: 'yes' })).toBe(false);
    expect(isValidApprovalContent(requested, { confirm: 'send' })).toBe(true);
    expect(project(SOCIAL_DRAFT).requestedSchema).toBeNull();
  });

  it('says a social post is not posted for the artist', () => {
    const item = project(SOCIAL_DRAFT);
    expect(item.facts).toEqual([
      "Jovie can't post to Instagram for you yet, so approving won't post it.",
    ]);
    expect(
      releaseDraftPayloadSchema.parse(item.payload).approxRecipients
    ).toBeNull();
  });

  it.each([
    ['link-broken', ['retry', 'edit', 'reject']],
    ['link-unchecked', ['retry', 'edit', 'reject']],
    ['timing-out-of-date', ['reject', 'edit', 'retry']],
    ['release-missing', ['reject', 'edit', 'retry']],
    ['send-unconfirmed', []],
  ] as const)('shows a saved %s hold with its next steps', (code, steps) => {
    const item = project(fixtureDraft({ hold: HOLDS[code] }));
    const payload = releaseDraftPayloadSchema.parse(item.payload);
    expect(payload.hold).toEqual({ ...HOLDS[code], source: 'approval' });
    expect(item.recommendation).toBe(HOLDS[code].reason);
    expect(releaseDraftSteps(payload.hold)).toEqual(steps);
  });

  it('holds a draft written before the checks and offers only reject', () => {
    const draft = fixtureDraft({ createdAt: '2026-12-20T09:00:00.000Z' });
    expect(isDraftedBeforeChecks(draft)).toBe(true);
    expect(
      isDraftedBeforeChecks({ createdAt: RELEASE_DRAFT_CHECKS_STARTED_AT })
    ).toBe(false);
    const item = project(draft);
    const payload = releaseDraftPayloadSchema.parse(item.payload);
    expect(payload.hold?.code).toBe('drafted-before-checks');
    expect(payload.hold?.source).toBe('precheck');
    expect(releaseDraftSteps(payload.hold)).toEqual(['reject']);
    expect(item.requestedSchema).toBeNull();
  });

  it('keeps the revision when only a precheck hold appears', () => {
    const plain = project();
    const prechecked = project(fixtureDraft(), {
      precheckHold: HOLDS['timing-out-of-date'],
    });
    expect(prechecked.revision).toBe(plain.revision);
    expect(
      releaseDraftPayloadSchema.parse(prechecked.payload).hold?.source
    ).toBe('precheck');
    const saved = project(fixtureDraft({ hold: HOLDS['link-broken'] }));
    expect(saved.revision).not.toBe(plain.revision);
  });

  it('round-trips the source ref', () => {
    expect(parseReleaseDraftSourceRef(project().sourceRef)).toEqual({
      runId: RUN,
      draftId: 'sms-1',
    });
    expect(parseReleaseDraftSourceRef('no-separator')).toBeNull();
  });
});

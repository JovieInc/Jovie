import type { OvieInboxCase } from '@/lib/ovie/inbox';
import { LINEAR_REAL_UPLOAD_PATH } from '@/lib/ovie/linear-inbox-body.fixtures';

export const OVIE_INBOX_FIXTURE_NOW = Date.parse('2026-12-22T20:00:00Z');
const picture = `/api/admin/hud/linear-upload/${LINEAR_REAL_UPLOAD_PATH}`;

const TITLES = [
  'Pen draft for approval: homepage',
  'App submission readiness: test account and screenshots',
  'Taste: homepage hero with a real product shot',
  'Discovery returned zero results across all queries',
  'Parity decision: own cues and media or licensed video',
  'Taste: artist profiles rebuild',
  'Taste: smart links rebuild',
  'Pen draft for approval: claim',
] as const;

export const OVIE_INBOX_FIXTURE_CASES: readonly OvieInboxCase[] = TITLES.map(
  (title, index) => ({
    contract: 'jovie.interaction-case/v1',
    id: `linear:${index}`,
    kind: 'portfolio',
    source: { system: 'linear', id: `${index}`, revision: null },
    title,
    body:
      index === 0
        ? [
            `![homepage](${picture})`,
            '',
            'The homepage draft is ready. The hero keeps one product shot and one action.',
            '',
            '## What changed',
            '',
            'The headline fits on two lines, the product shot is the only accent, and pricing moved below the proof section.',
            '',
            '## Decide',
            '',
            'Accept the draft, or say what to change.',
          ].join('\n')
        : 'Review the proposal and choose the direction. The evidence is attached.',
    recommendation: 'Review the draft.',
    owner: 'founder',
    state: 'needs_you',
    priority: 1,
    createdAt: new Date(
      OVIE_INBOX_FIXTURE_NOW - (index * 40 + 5) * 3_600_000
    ).toISOString(),
    nextAction: 'Review',
    waitingUntil: null,
    decisionDefault: null,
    confidence: null,
    evidence: [`https://linear.app/jovie/issue/JOV-${100 + index}`],
    decisionTarget: { kind: 'linear', id: `${index}` },
  })
);

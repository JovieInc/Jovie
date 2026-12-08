import type { DesignReviewInboxItem } from './contract';

/**
 * V1 catalog: code-rendered captures represented by checked-in product
 * screenshots. Production ingests PR Visual Review artifacts (same routes +
 * viewports) into this shape; until that pipe lands, Tim can annotate against
 * stable renders and file feedback on the linked Linear issue / PR.
 */
export const DESIGN_REVIEW_INBOX_CATALOG: readonly DesignReviewInboxItem[] = [
  {
    id: 'profile-public-desktop',
    title: 'Artist profile · public',
    route: '/[username]',
    viewport: 'desktop',
    captureLabel: 'PR Visual Review · desktop',
    src: '/product-screenshots/profile-desktop.png',
    width: 1280,
    height: 720,
    contentDigest:
      'design-review:profile-desktop:pr-visual-review/jovie.critical-journey-capture/v1',
    revision: 'capture-1',
    capturedAt: '2026-12-07T23:55:00.000Z',
    source: 'pr-visual-review',
    linear: {
      identifier: 'JOV-16981',
      issueId: '55be69a1-0291-4f2c-b15a-6d118bd0b00a',
      url: 'https://linear.app/jovie/issue/JOV-16981/ovie-design-review-inbox-code-rendered-screens-annotate-linearpr',
    },
    pr: {
      number: 28180,
      url: 'https://github.com/JovieInc/Jovie/pull/28180',
      headSha: 'pending-ingest',
    },
  },
  {
    id: 'profile-public-mobile',
    title: 'Artist profile · public',
    route: '/[username]',
    viewport: 'mobile',
    captureLabel: 'PR Visual Review · phone',
    src: '/product-screenshots/profile-phone.png',
    width: 390,
    height: 844,
    contentDigest:
      'design-review:profile-phone:pr-visual-review/jovie.critical-journey-capture/v1',
    revision: 'capture-1',
    capturedAt: '2026-12-07T23:55:00.000Z',
    source: 'pr-visual-review',
    linear: {
      identifier: 'JOV-16822',
      issueId: '992f3af6-3769-401e-aa33-4326d238b1df',
      url: 'https://linear.app/jovie/issue/JOV-16822/jovie-artboards-first-editable-homepage-board-without-pen-or-codex',
    },
    pr: {
      number: 28180,
      url: 'https://github.com/JovieInc/Jovie/pull/28180',
      headSha: 'pending-ingest',
    },
  },
  {
    id: 'fleet-inbox-detail-desktop',
    title: 'Fleet inbox · inline capture',
    route: '/app/ov/room',
    viewport: 'desktop',
    captureLabel: 'Storybook / component capture',
    src: '/product-screenshots/tim-white-profile-live-desktop.png',
    width: 1280,
    height: 720,
    contentDigest:
      'design-review:fleet-detail:storybook/jovie.critical-journey-capture/v1',
    revision: 'capture-1',
    capturedAt: '2026-12-07T23:55:00.000Z',
    source: 'storybook',
    linear: {
      identifier: 'JOV-16947',
      issueId: 'e9d3e5f9-b17e-41a8-b65e-9cc623c3e6e3',
      url: 'https://linear.app/jovie/issue/JOV-16947/ov-inbox-inline-embeddable-images-in-fleet-message-detail-sanitized',
    },
    pr: null,
  },
] as const;

export function getDesignReviewInboxItem(
  id: string
): DesignReviewInboxItem | undefined {
  return DESIGN_REVIEW_INBOX_CATALOG.find(item => item.id === id);
}

/** Operator design-review inbox: workbench story owns pixels (JOV-16981). */
export function registerDesignReviewInboxStoryRoutes(storyRoutes) {
  const route =
    '/iframe.html?id=features-admin-designreviewinbox-designreviewinboxworkbench--catalog&viewMode=story';

  for (const file of [
    'app/app/(shell)/admin/design-review/page.tsx',
    'components/features/admin/design-review-inbox/DesignReviewInboxWorkbench.stories.tsx',
    'components/features/admin/design-review-inbox/DesignReviewInboxWorkbench.tsx',
  ]) {
    storyRoutes.set(`apps/web/${file}`, route);
  }
}

/** Operator Inbox: full-queue story plus pen-draft inline image variants (JOV-16947). */
const OPERATOR_INBOX_FULL_QUEUE_ROUTE =
  '/iframe.html?id=features-admin-hud-ovieinbox--full-queue&viewMode=story';

export function registerOvieHudInboxStoryRoutes(storyRoutes) {
  const supportMailRoute =
    '/iframe.html?id=features-admin-hud-ovieinbox--support-mail&viewMode=story';
  for (const file of ['record.server.ts', 'support-follow-up.server.ts']) {
    storyRoutes.set(`apps/web/lib/customer-voice/${file}`, supportMailRoute);
  }

  for (const [file, id] of [
    [
      'apps/web/components/features/admin/hud/OvieInbox.states.stories.tsx',
      'features-admin-hud-ovieinbox-states--pen-draft-inline-image',
    ],
    [
      'apps/web/components/features/admin/hud/OvieInboxBody.stories.tsx',
      'features-admin-hud-ovieinboxbody--pen-draft-markdown',
    ],
    [
      'apps/web/components/features/admin/hud/OvieInboxBody.tsx',
      'features-admin-hud-ovieinboxbody--pen-draft-markdown',
    ],
    [
      'apps/web/components/features/admin/hud/OvieInboxMarkdownImage.stories.tsx',
      'features-admin-hud-ovieinboxmarkdownimage--proxy-path-preview',
    ],
    [
      'apps/web/components/features/admin/hud/OvieInboxMarkdownImage.tsx',
      'features-admin-hud-ovieinboxmarkdownimage--proxy-path-preview',
    ],
  ]) {
    storyRoutes.set(file, `/iframe.html?id=${id}&viewMode=story`);
  }

  for (const file of [
    'app/app/(shell)/admin/inbox/page.tsx',
    'components/features/admin/hud/OvieInbox.stories.tsx',
    'components/features/admin/hud/OvieInbox.tsx',
    'components/features/admin/hud/OvieInboxBody.tsx',
    'components/features/admin/hud/OvieInboxMarkdownImage.tsx',
    'components/features/admin/hud/useOvieInboxDecisions.ts',
    'components/jovie/components/ChatMarkdown.tsx',
    'lib/hud/linear-actions.ts',
    'lib/ovie/discuss-decision.ts',
    'lib/ovie/inbox-decision-request.ts',
    'lib/ovie/inbox.server.ts',
    'lib/ovie/inbox.ts',
    'lib/ovie/linear-ask.ts',
    'lib/ovie/linear-inbox-body.fixtures.ts',
    'lib/ovie/linear-inbox-body.ts',
    'lib/ovie/read-operator-asks.ts',
    'lib/ovie/summer-cards.server.ts',
  ]) {
    storyRoutes.set(`apps/web/${file}`, OPERATOR_INBOX_FULL_QUEUE_ROUTE);
  }
}

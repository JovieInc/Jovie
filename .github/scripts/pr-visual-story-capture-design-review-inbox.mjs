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

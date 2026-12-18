/** JOV-17153: Admin Audience > People table and shared name cells. */
export function registerAdminContactsStoryRoutes(storyRoutes) {
  const adminContactsRoute =
    '/iframe.html?id=admin-tables-contacts--default&viewMode=story';
  for (const file of [
    'apps/web/components/features/admin/contacts-table/AdminContactsTable.tsx',
    'apps/web/components/features/admin/contacts-table/AdminContactsTable.stories.tsx',
    'apps/web/components/features/admin/contacts-table/AdminContactsTable.states.stories.tsx',
    'apps/web/components/features/admin/contacts-table/admin-contact-table-shared.tsx',
    'apps/web/components/features/admin/contacts-table/admin-contact-table-shared.stories.tsx',
    'apps/web/components/features/admin/contacts/AdminContactStageMark.tsx',
    'apps/web/components/features/admin/contacts/AdminContactStageMark.stories.tsx',
  ]) {
    storyRoutes.set(file, adminContactsRoute);
  }

  const personCellAnonymousRoute =
    '/iframe.html?id=organisms-table-atoms-personcell--anonymous&viewMode=story';
  for (const file of [
    'apps/web/components/organisms/table/atoms/PersonCell.tsx',
    'apps/web/components/organisms/table/atoms/PersonCell.stories.tsx',
  ]) {
    storyRoutes.set(file, personCellAnonymousRoute);
  }
}

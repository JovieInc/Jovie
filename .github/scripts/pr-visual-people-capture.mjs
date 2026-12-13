import {
  CONTACTS_CAPTURE_ROUTE,
  measurePrimaryPeopleRows,
} from './pr-visual-contacts-capture.mjs';
import {
  CONTACTS_INSIGHTS_CAPTURE_FILES,
  CONTACTS_INSIGHTS_CAPTURE_ROUTE,
  hasContactsInsightsCaptureState,
  prepareContactsInsightsCapture,
} from './pr-visual-contacts-insights-capture.mjs';

export const PEOPLE_CAPTURE_ROUTES = Object.freeze({
  audience: '/demo/audience?capture=crm',
  audienceLoading: '/demo/audience?capture=loading',
  contactsLoading: '/demo/audience?capture=contacts-loading',
  contactsSkeleton: '/demo/audience?capture=contacts-skeleton',
});
const { audience, audienceLoading, contactsLoading, contactsSkeleton } =
  PEOPLE_CAPTURE_ROUTES;
const ROOT = 'apps/web/components/features/dashboard/organisms/';
const SOURCE_ROUTES = new Map([
  [
    'apps/web/components/organisms/table/atoms/AudienceMobileCard.tsx',
    [audience],
  ],
  [`${ROOT}dashboard-audience-table/AudienceTableSubheader.tsx`, [audience]],
  [`${ROOT}dashboard-audience-table/types.ts`, [audience]],
  [`${ROOT}dashboard-audience-table/utils/column-renderers.tsx`, [audience]],
  [
    `${ROOT}dashboard-audience-table/AudienceTableSubheader.stories.tsx`,
    [audience],
  ],
  // Populated contacts evidence lives on /app/contacts. Loading chrome is
  // certified via ContactsTable.stories and ContactsTableSkeleton demo routes.
  [`${ROOT}contacts-table/ContactsTable.tsx`, [CONTACTS_CAPTURE_ROUTE]],
  [`${ROOT}contacts-table/ContactsTable.stories.tsx`, [contactsLoading]],
  [
    `${ROOT}contacts-table/ContactsTable.states.stories.tsx`,
    [CONTACTS_CAPTURE_ROUTE],
  ],
  // Populated Contact/Audience detail rails share /app/contacts capture
  // (contacts tab opens ContactDetailSidebar; audience tab hosts this rail).
  [
    `${ROOT}audience-member-sidebar/AudienceMemberSidebar.tsx`,
    [CONTACTS_CAPTURE_ROUTE],
  ],
  [
    `${ROOT}audience-member-sidebar/AudienceMemberSidebar.stories.tsx`,
    [CONTACTS_CAPTURE_ROUTE],
  ],
  [
    `${ROOT}audience-member-sidebar/AudienceMemberSidebar.states.stories.tsx`,
    [CONTACTS_CAPTURE_ROUTE],
  ],
  [`${ROOT}contacts-table/ContactsTableSkeleton.tsx`, [contactsSkeleton]],
  [
    `${ROOT}contacts-table/ContactsTableSkeleton.stories.tsx`,
    [contactsSkeleton],
  ],
  [
    `${ROOT}dashboard-audience-table/DashboardAudienceTableUnified.tsx`,
    [audience],
  ],
  [
    `${ROOT}dashboard-audience-table/DashboardAudienceTableUnified.stories.tsx`,
    [audience],
  ],
  [
    `${ROOT}dashboard-audience-table/AudienceTableLoadingShell.tsx`,
    [audienceLoading],
  ],
  [
    `${ROOT}dashboard-audience-table/AudienceTableLoadingShell.stories.tsx`,
    [audienceLoading],
  ],
  [
    'apps/web/components/features/demo/DemoAudienceWorkspace.tsx',
    Object.values(PEOPLE_CAPTURE_ROUTES),
  ],
  [
    'apps/web/components/features/demo/DemoAudienceWorkspace.stories.tsx',
    Object.values(PEOPLE_CAPTURE_ROUTES),
  ],
]);
for (const file of CONTACTS_INSIGHTS_CAPTURE_FILES) {
  SOURCE_ROUTES.set(file, [CONTACTS_INSIGHTS_CAPTURE_ROUTE]);
}
const STATES = new Map([
  [CONTACTS_CAPTURE_ROUTE, 'contacts-selected-detail'],
  [audience, 'audience-primary-loaded'],
  [audienceLoading, 'audience-primary-loading'],
  [contactsLoading, 'contacts-query-loading'],
  [contactsSkeleton, 'contacts-chunk-loading'],
]);

/** Unknown neighbors remain unsupported; each known source has a real producer. */
export function peopleCaptureRoutes(file) {
  return SOURCE_ROUTES.get(file) ?? null;
}

export function hasPeopleCaptureState(route, observed, viewport) {
  if (route === CONTACTS_INSIGHTS_CAPTURE_ROUTE) {
    return hasContactsInsightsCaptureState(observed);
  }
  const state = STATES.get(route);
  if (!state) return true;
  if (observed?.state !== state) return false;
  if (viewport === 'mobile' && [audience, audienceLoading].includes(route)) {
    return (
      observed.presentation === 'mobile' &&
      Number.isInteger(observed.rowCount) &&
      observed.rowCount > 0
    );
  }
  return (
    observed.rowMode === 'list' &&
    Array.isArray(observed.rowHeights) &&
    observed.rowHeights.length > 0 &&
    observed.rowHeights.every(
      height => Number.isFinite(height) && Math.abs(height - 44) <= 1
    )
  );
}

async function measureAudienceToolbar(page, timeout) {
  const toolbar = page.getByTestId('audience-table-toolbar');
  await toolbar.waitFor({ state: 'visible', timeout });
  const geometry = await toolbar.evaluate(element => {
    const { left, right, width, height } = element.getBoundingClientRect();
    const tabs = [];
    for (const tab of element.querySelectorAll('[role="tab"]')) {
      const bounds = tab.getBoundingClientRect();
      const label = tab.querySelector('span')?.getBoundingClientRect();
      tabs.push({
        left: bounds.left,
        right: bounds.right,
        labelLeft: label?.left ?? Number.NaN,
        labelRight: label?.right ?? Number.NaN,
      });
    }
    return {
      left,
      right,
      width,
      height,
      scrollWidth: element.scrollWidth,
      tabs,
    };
  });
  if (
    geometry.width <= 0 ||
    geometry.scrollWidth > geometry.width + 1 ||
    geometry.tabs.length !== 3 ||
    geometry.tabs.some(
      tab =>
        Object.values(tab).some(value => !Number.isFinite(value)) ||
        tab.left < geometry.left - 1 ||
        tab.right > geometry.right + 1 ||
        tab.labelRight <= tab.labelLeft ||
        tab.labelLeft < tab.left - 1 ||
        tab.labelRight > tab.right + 1
    )
  ) {
    throw new Error(
      'Audience toolbar has clipped labels or overflowing controls'
    );
  }
  return {
    width: geometry.width,
    height: geometry.height,
    tabWidths: geometry.tabs.map(tab => tab.right - tab.left),
  };
}

/** The existing read-only demo shell renders the actual table/loading components. */
export async function preparePeopleCapture(
  page,
  route,
  { viewport = 'desktop', timeout = 30_000 } = {}
) {
  if (route === CONTACTS_INSIGHTS_CAPTURE_ROUTE)
    return {
      ...(await prepareContactsInsightsCapture(page, { timeout })),
      viewport,
    };
  if (!Object.values(PEOPLE_CAPTURE_ROUTES).includes(route)) return null;
  const target =
    route === audience
      ? 'demo-audience-capture-crm'
      : route === audienceLoading
        ? 'dashboard-audience-loading'
        : route === contactsLoading
          ? 'contacts-table'
          : 'contacts-table-loading';
  const root = page.getByTestId(target).filter({ visible: true }).first();
  await root.waitFor({ state: 'visible', timeout });
  if (viewport === 'mobile' && [audience, audienceLoading].includes(route)) {
    const toolbar = await measureAudienceToolbar(page, timeout);
    const rows = (
      route === audience
        ? root.getByRole('button', { name: /^View details for / })
        : root.getByTestId('audience-mobile-loading-row')
    ).filter({ visible: true });
    await rows.first().waitFor({ state: 'visible', timeout });
    const rowCount = await rows.count();
    if (!rowCount) throw new Error('Audience mobile presentation has no rows');
    return {
      state: STATES.get(route),
      presentation: 'mobile',
      rowCount,
      toolbar,
    };
  }
  const table = root.getByRole('table').filter({ visible: true }).first();
  const geometry = await measurePrimaryPeopleRows(table, timeout);
  return { state: STATES.get(route), ...geometry };
}

export function applyPeopleCaptureOutcome(
  peopleState,
  observed,
  actions,
  result
) {
  const insights = peopleState.state === 'contacts-insights-analytics';
  actions.push(
    insights
      ? 'await-contacts-insights-analytics'
      : 'assert-primary-people-presentation'
  );
  Object.assign(observed, peopleState, { requiredState: peopleState.state });
  result.assertion.expectedOutcome = insights
    ? 'Contacts Insights shows the measured analytics and rankings from its isolated, synthetic seven-day fixture.'
    : 'Actual populated or loading people rows render at 44px on desktop; Audience mobile retains its card presentation.';
}

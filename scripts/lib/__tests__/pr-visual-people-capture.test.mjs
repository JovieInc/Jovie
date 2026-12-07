import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { prepareContactsCapture } from '../../../.github/scripts/pr-visual-contacts-capture.mjs';
import {
  hasPeopleCaptureState,
  PEOPLE_CAPTURE_ROUTES,
  preparePeopleCapture,
} from '../../../.github/scripts/pr-visual-people-capture.mjs';
import { validateCaptureManifest } from '../../../.github/scripts/pr-visual-review.mjs';
import { createContactsCapturePage as pageFixture } from './fixtures/contacts-capture-page.mjs';

const modes = [
  ['audience', 'audience-primary-loaded'],
  ['audienceLoading', 'audience-primary-loading'],
  ['contactsLoading', 'contacts-query-loading'],
  ['contactsSkeleton', 'contacts-chunk-loading'],
];

for (const [mode, state] of modes) {
  test(`${mode} measures the real row boxes before certifying desktop coverage`, async () => {
    const fixture = pageFixture();
    const observed = await preparePeopleCapture(
      fixture.page,
      PEOPLE_CAPTURE_ROUTES[mode]
    );
    assert.deepEqual(observed, {
      state,
      rowMode: 'list',
      rowHeights: [44, 44],
    });
    assert.equal(
      hasPeopleCaptureState(PEOPLE_CAPTURE_ROUTES[mode], observed, 'desktop'),
      true
    );
    assert.ok(
      fixture.events.some(event =>
        event.includes('tbody tr.system-b-table-row-height')
      )
    );
  });
}

test('the producer rejects wrong mode, wrong actual row height, and empty tables', async () => {
  for (const options of [
    { rowMode: 'dense' },
    { heights: [40] },
    { heights: [44, 32] },
    { heights: [] },
    { heights: [0, 0] },
    { heights: [Number.NaN] },
  ]) {
    await assert.rejects(
      preparePeopleCapture(
        pageFixture(options).page,
        PEOPLE_CAPTURE_ROUTES.audience,
        { timeout: 20 }
      ),
      /Primary people/
    );
  }
});

test('Contacts re-reads row geometry when the mobile table is replaced during capture', async () => {
  const fixture = pageFixture({
    rowHeightSamples: [Array(20).fill(0), [44, 44]],
  });

  const observed = await prepareContactsCapture(fixture.page, { timeout: 300 });
  assert.deepEqual(observed.rowHeights, [44, 44]);
});

test('Contacts rejects a measurable wrong row after the table is replaced', async () => {
  const fixture = pageFixture({
    rowHeightSamples: [
      [0, 0],
      [44, 40],
    ],
  });

  await assert.rejects(
    prepareContactsCapture(fixture.page, { timeout: 300 }),
    /did not render at 44px/
  );
});

test('Audience mobile uses its existing cards and loading rows without imposing desktop geometry', async () => {
  for (const [mode, state] of modes.slice(0, 2)) {
    const fixture = pageFixture({
      rowMode: 'dense',
      heights: [72],
      mobileCount: 3,
    });
    const observed = await preparePeopleCapture(
      fixture.page,
      PEOPLE_CAPTURE_ROUTES[mode],
      { viewport: 'mobile' }
    );
    assert.deepEqual(observed, {
      state,
      presentation: 'mobile',
      rowCount: 3,
      toolbar: { width: 390, height: 80, tabWidths: [88, 88, 88] },
    });
    assert.equal(
      hasPeopleCaptureState(PEOPLE_CAPTURE_ROUTES[mode], observed, 'mobile'),
      true
    );
    assert.equal(
      fixture.events.some(event => event.includes('tbody')),
      false
    );
    await assert.rejects(
      preparePeopleCapture(
        pageFixture({ mobileCount: 0 }).page,
        PEOPLE_CAPTURE_ROUTES[mode],
        { viewport: 'mobile' }
      ),
      /mobile presentation has no rows/
    );
  }
});

test('Contacts mobile still measures its horizontally scrollable table', async () => {
  const observed = await preparePeopleCapture(
    pageFixture().page,
    PEOPLE_CAPTURE_ROUTES.contactsLoading,
    { viewport: 'mobile' }
  );
  assert.ok(observed && 'rowMode' in observed && 'rowHeights' in observed);
  assert.equal(observed.rowMode, 'list');
  assert.deepEqual(observed.rowHeights, [44, 44]);
});

test('Audience mobile rejects clipped tab labels and overflowing toolbar controls', async () => {
  for (const options of [
    { toolbarWidth: 180 },
    { toolbarScrollWidth: 500 },
    { tabWidth: 40 },
    { tabLabelWidth: 0 },
  ]) {
    for (const route of [
      PEOPLE_CAPTURE_ROUTES.audience,
      PEOPLE_CAPTURE_ROUTES.audienceLoading,
    ]) {
      await assert.rejects(
        preparePeopleCapture(pageFixture(options).page, route, {
          viewport: 'mobile',
        }),
        /Audience toolbar/
      );
    }
  }
});

test('manifest validation requires the matching presentation and measured geometry', () => {
  const route = PEOPLE_CAPTURE_ROUTES.audienceLoading;
  const manifest = {
    routes: [route],
    viewports: { desktop: {} },
    captures: [
      {
        route,
        viewport: 'desktop',
        status: 'captured',
        path: 'audience-loading.png',
      },
    ],
  };
  assert.equal(validateCaptureManifest(manifest).ok, false);
  for (const observed of [
    { state: 'audience-primary-loaded', rowMode: 'list', rowHeights: [44] },
    { state: 'audience-primary-loading', rowMode: 'list', rowHeights: [40] },
    { state: 'audience-primary-loading', rowMode: 'list', rowHeights: [] },
    { state: 'audience-primary-loading', presentation: 'mobile', rowCount: 3 },
  ]) {
    manifest.captures[0].observed = observed;
    assert.equal(validateCaptureManifest(manifest).ok, false);
  }
  manifest.captures[0].observed = {
    state: 'audience-primary-loading',
    rowMode: 'list',
    rowHeights: [44],
  };
  assert.equal(validateCaptureManifest(manifest).ok, true);
});

test('Audience member sidebar uses the existing Contacts workspace capture', () => {
  const routing = routeChangedFiles([
    'apps/web/components/features/dashboard/organisms/audience-member-sidebar/AudienceMemberSidebar.tsx',
  ]);
  assert.deepEqual(routing.routes, ['/app/contacts']);
  assert.equal(routing.missingCoverage, undefined);
});

test('the people-table slice preserves every required capture within the unchanged twelve-target limit', () => {
  const root = 'apps/web/components/features/dashboard/organisms/';
  const routing = routeChangedFiles([
    `${root}contacts-table/ContactsTable.tsx`,
    `${root}contacts-table/ContactsTableSkeleton.tsx`,
    `${root}audience-member-sidebar/AudienceMemberSidebar.tsx`,
    `${root}dashboard-audience-table/DashboardAudienceTableUnified.tsx`,
    `${root}dashboard-audience-table/AudienceTableLoadingShell.tsx`,
    `${root}dashboard-audience-table/AudienceTableSubheader.tsx`,
    `${root}dashboard-audience-table/AudienceTableSubheader.stories.tsx`,
    'apps/web/components/features/demo/DemoAudienceWorkspace.tsx',
    'apps/web/components/organisms/table/table.styles.ts',
    'apps/web/components/organisms/UnifiedSidebar.tsx',
  ]);
  assert.deepEqual(
    routing.routes,
    ['/', '/app/contacts', ...Object.values(PEOPLE_CAPTURE_ROUTES)].sort()
  );
  assert.equal(routing.missingCoverage, undefined);
  const captures = routing.routes.flatMap(route =>
    ['desktop', 'mobile'].map(viewport => {
      const entry = modes.find(
        ([mode]) => PEOPLE_CAPTURE_ROUTES[mode] === route
      );
      const state =
        entry?.[1] ??
        (route === '/app/contacts' ? 'contacts-selected-detail' : undefined);
      const observed =
        viewport === 'mobile' && entry && modes.slice(0, 2).includes(entry)
          ? { state, presentation: 'mobile', rowCount: 3 }
          : {
              state,
              rowMode: 'list',
              rowHeights: [44],
              selectedContact: 'Priya Anand',
            };
      return {
        route,
        viewport,
        observed,
        status: 'captured',
        path: `${encodeURIComponent(route)}-${viewport}.png`,
      };
    })
  );
  const manifest = {
    routes: routing.routes,
    viewports: { desktop: {}, mobile: {} },
    captures,
  };
  assert.equal(captures.length, 12);
  assert.deepEqual(validateCaptureManifest(manifest), {
    ok: true,
    failures: [],
  });
  const tooMany = {
    ...manifest,
    captures: [
      ...captures,
      {
        route: '/extra-a',
        viewport: 'desktop',
        status: 'captured',
        path: 'extra-a.png',
      },
      {
        route: '/extra-b',
        viewport: 'desktop',
        status: 'captured',
        path: 'extra-b.png',
      },
      {
        route: '/extra-c',
        viewport: 'desktop',
        status: 'captured',
        path: 'extra-c.png',
      },
    ],
  };
  assert.ok(
    validateCaptureManifest(tooMany).failures.includes('too many captures: 15')
  );
});

test('unrelated neighbors keep their explicit coverage gap', async () => {
  const neighbor =
    'apps/web/components/features/dashboard/organisms/dashboard-audience-table/FutureAudienceView.tsx';
  assert.deepEqual(routeChangedFiles([neighbor]).missingCoverage, [
    { file: neighbor, reason: 'unsupported-surface' },
  ]);
  assert.equal(await preparePeopleCapture(pageFixture().page, '/other'), null);
});

test('Contacts requires populated data, selects an existing contact, and verifies matching detail', async () => {
  const { page, events, railWaits } = pageFixture();
  assert.deepEqual(await prepareContactsCapture(page), {
    state: 'contacts-selected-detail',
    selectedContact: 'Priya Anand',
    rowMode: 'list',
    rowHeights: [44, 44],
  });
  assert.ok(events.includes('select-existing-contact'));
  assert.ok(events.some(event => event.includes('match:Priya Anand')));
  assert.ok(
    events
      .at(-1)
      .includes('[aria-label="Contact details"][data-rail-phase="open"]')
  );
  assert.deepEqual(railWaits, [{ state: 'visible', timeout: 30_000 }]);
});

test('Contacts cannot certify an opening rail merely because its matching header is visible', async () => {
  const fixture = pageFixture({ railPhase: 'opening' });
  await assert.rejects(
    prepareContactsCapture(fixture.page, { timeout: 1_200 }),
    /Contact details still opening/
  );
  assert.ok(fixture.events.some(event => event.includes('match:Priya Anand')));
  assert.deepEqual(fixture.railWaits, [{ state: 'visible', timeout: 1_200 }]);
});

test('Contacts cannot certify an empty/error table or an unrelated detail rail', async () => {
  const loading = pageFixture({ loaded: false });
  await assert.rejects(
    prepareContactsCapture(loading.page),
    /Contacts data unavailable/
  );
  assert.equal(loading.events.includes('select-existing-contact'), false);
  await assert.rejects(
    prepareContactsCapture(pageFixture({ matchingRail: false }).page),
    /Selected contact detail missing/
  );
});

test('Contacts cannot certify an unauthenticated page', async () => {
  const fixture = pageFixture({ authenticated: false });
  await assert.rejects(
    prepareContactsCapture(fixture.page),
    /Authenticated Contacts workspace unavailable/
  );
  assert.equal(fixture.events.includes('select-existing-contact'), false);
});

test('Contacts requires actual 44px rows before selecting a contact', async () => {
  for (const options of [
    { rowMode: 'dense' },
    { heights: [40] },
    { heights: [] },
  ]) {
    const fixture = pageFixture(options);
    await assert.rejects(
      prepareContactsCapture(fixture.page, { timeout: 20 }),
      /Primary people/
    );
    assert.equal(fixture.events.includes('select-existing-contact'), false);
  }
});

test('Contacts requires selected-detail evidence even if a PNG was recorded', () => {
  const manifest = {
    routes: ['/app/contacts'],
    viewports: { desktop: {} },
    captures: [
      {
        route: '/app/contacts',
        viewport: 'desktop',
        status: 'captured',
        path: 'contacts.png',
      },
    ],
  };
  assert.equal(validateCaptureManifest(manifest).ok, false);
  manifest.captures[0].observed = {
    state: 'contacts-selected-detail',
    selectedContact: 'Priya Anand',
    rowMode: 'list',
    rowHeights: [44],
  };
  assert.equal(validateCaptureManifest(manifest).ok, true);
});

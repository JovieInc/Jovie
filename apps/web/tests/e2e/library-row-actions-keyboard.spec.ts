import { writeFile } from 'node:fs/promises';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
} from '@playwright/test';
import {
  compareGridGeometry,
  GRID_GEOMETRY_TOLERANCE_PX,
} from './utils/row-actions-geometry-assertions';
import {
  readGridFocus,
  readGridGeometry,
  settleGrid,
  tabAcrossGridRow,
} from './utils/row-actions-geometry-browser';

const WIDTHS = [390, 1440, 2560] as const;
const ACTION_SLOT = '[data-testid^="library-row-actions-"]';
const ACTION_CONTROL = '[data-slot="common-dropdown-trigger-control"]';

type View = 'table' | 'list';
type ActivationKey = 'Enter' | 'Space';
type FocusOrder = Awaited<ReturnType<typeof tabAcrossGridRow>>;

const LIST_COLUMN_MARKERS = [
  { selector: '.system-b-library-release-title', name: 'Item' },
  { selector: '[data-testid^="library-status-glyph-"]', name: 'Status' },
  { selector: '[data-testid^="library-share-url-cell-"]', name: 'Share URL' },
  { selector: '[data-dsp-badge-stack]', name: 'Providers' },
  { selector: ACTION_SLOT, name: 'Actions' },
  { selector: '[data-table-cell-content] > span[title]', name: 'Release Date' },
];

test.describe.configure({ retries: 0 });
test.use({
  storageState: { cookies: [], origins: [] },
  screenshot: 'off',
  video: 'off',
  trace: 'off',
});
test.skip(
  process.env.LIBRARY_GRID_GEOMETRY !== '1',
  'Opt-in geometry proof against the local, synthetic render fixtures'
);

function checkFocusOrder(before: FocusOrder, after: FocusOrder) {
  const failures: string[] = [];
  const order = ({ stops }: FocusOrder) =>
    stops.map(stop => stop.key).join(' → ');
  if (!before.exitedRow || !after.exitedRow)
    failures.push('Tab did not exit the row');
  if (before.stops.length === 0)
    failures.push('No keyboard stop was reached in the row');
  if (order(before) !== order(after)) {
    failures.push(`Tab order changed: ${order(before)} → ${order(after)}`);
  }
  for (const [index, stop] of before.stops.entries()) {
    if (stop.visible && !after.stops[index]?.visible) {
      failures.push(`Cell ${stop.key} lost visible focus after dismissal`);
    }
  }
  return failures;
}

async function openFixture(page: Page, view: View, baseURL?: string) {
  if (
    !baseURL ||
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname)
  ) {
    throw new Error('Library geometry proof requires a loopback BASE_URL');
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const response = await page.goto('/renders/surfaces/library-work', {
    waitUntil: 'networkidle',
  });
  expect(
    response?.status(),
    'Expected the signed-out fixture (enable NEXT_PUBLIC_E2E_MODE=1 and PUBLIC_NOAUTH_SMOKE=1)'
  ).toBe(200);
  const root = page.getByTestId('library-work-render-fixture');
  if (view === 'list') {
    await root.getByLabel('List View', { exact: true }).click();
  }
  const row = root.getByTestId(
    view === 'list' ? /^library-release-row-/ : /^library-catalog-row-/
  );
  const release = row.filter({
    has: page.getByText('Take Me Over', { exact: true }),
  });
  await release.waitFor({ state: 'visible' });
  await page.addStyleTag({
    content:
      '*, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }',
  });
  await settleGrid(page);
  return release;
}

type ReadGeometry = Awaited<ReturnType<typeof readGridGeometry>>;

function checkGeometry(before: ReadGeometry, after: ReadGeometry) {
  if (
    !before.snapshot ||
    !after.snapshot ||
    before.cellIndex !== after.cellIndex
  ) {
    return {
      failures: ['The target cell or control disappeared or changed column'],
      deltas: null,
    };
  }
  return compareGridGeometry(before.snapshot, after.snapshot, before.cellIndex);
}

async function prove(
  info: TestInfo,
  context: { view: View; width: number; key: ActivationKey },
  measure: (observations: Record<string, unknown>) => Promise<string[]>
) {
  const observations: Record<string, unknown> = {};
  let failures: string[];
  try {
    failures = await measure(observations);
  } catch (error) {
    failures = [error instanceof Error ? error.message : String(error)];
  }
  const path = info.outputPath('grid-geometry.json');
  await writeFile(
    path,
    `${JSON.stringify(
      {
        schema: 'jovie.grid-geometry/v1',
        ...context,
        tolerancePx: GRID_GEOMETRY_TOLERANCE_PX,
        observations,
        failures,
      },
      null,
      2
    )}\n`
  );
  await info.attach('grid-geometry', { path, contentType: 'application/json' });
  expect(
    failures,
    `library-work/${context.view} at ${context.width}px / ${context.key}\n${failures.join('\n')}`
  ).toEqual([]);
}

async function proveActions(
  page: Page,
  row: Locator,
  observations: Record<string, unknown>,
  view: View,
  key: ActivationKey
) {
  const trigger = row.locator(`${ACTION_SLOT} ${ACTION_CONTROL}`);
  const selectors = {
    slot: `[data-table-cell-content]:has(> ${ACTION_SLOT})`,
    control: ACTION_SLOT,
    anchor: ACTION_CONTROL,
    columnMarkers: view === 'list' ? LIST_COLUMN_MARKERS : undefined,
  };
  const focusBefore = await tabAcrossGridRow(page, row);
  observations.focusBefore = focusBefore;
  await trigger.focus();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await settleGrid(page);
  const before = await readGridGeometry(row, selectors);
  observations.before = before;
  await page.keyboard.press(key);
  const menu = page.locator(
    '[data-slot="common-dropdown-content"][data-state="open"]'
  );
  await menu.waitFor({ state: 'visible' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await settleGrid(page);
  const after = await readGridGeometry(row, selectors);
  observations.after = after;
  observations.menu = await menu.evaluate(element => {
    const { x, width, right } = element.getBoundingClientRect();
    return { inRow: Boolean(element.closest('tr')), x, width, right };
  });
  const focusOpen = await readGridFocus(row);
  observations.focusOpen = focusOpen;
  const inspectorOpened = await page
    .getByTestId('library-asset-drawer')
    .and(page.locator('[aria-hidden="false"]'))
    .isVisible();
  observations.inspectorOpened = inspectorOpened;
  const comparison = checkGeometry(before, after);
  observations.deltas = comparison.deltas;
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await settleGrid(page);
  const focusRestored = await readGridFocus(row);
  observations.focusRestored = focusRestored;
  const triggerFocused = await trigger.evaluate(
    element => element === document.activeElement
  );
  const focusAfter = await tabAcrossGridRow(page, row);
  observations.focusAfter = focusAfter;
  return [
    ...comparison.failures,
    ...(inspectorOpened ? ['Actions: the row inspector opened'] : []),
    ...(!focusOpen?.inActionsMenu || !focusOpen.visible
      ? ['Actions: the open menu did not receive visible focus']
      : []),
    ...(!triggerFocused || !focusRestored?.visible
      ? ['Actions: Escape did not restore visible focus to More actions']
      : []),
    ...checkFocusOrder(focusBefore, focusAfter),
  ];
}

for (const width of WIDTHS) {
  test.describe(`${width}px dense Library grid`, () => {
    test.use({ viewport: { width, height: 900 } });

    for (const view of ['table', 'list'] as const) {
      for (const key of ['Enter', 'Space'] as const) {
        test(`Work ${view}: ${key} opens only the row action menu without shifting cells`, async ({
          page,
          baseURL,
        }, info) => {
          await prove(info, { view, width, key }, async observations => {
            const row = await openFixture(page, view, baseURL);
            return proveActions(page, row, observations, view, key);
          });
        });
      }
    }
  });
}

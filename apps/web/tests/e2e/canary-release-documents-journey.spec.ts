/**
 * Staging journey for the Documents slices (JOV-16962).
 *
 * Checks staging acceptance for Docs 5/8 (JOV-16785, #27950)
 * and Docs 7/8 (JOV-16788, #27952) on staging.jov.ie:
 *
 *   Docs 5/8  create a document from a release's Work inspector, see it
 *             listed on the release and in the Library, move it to another
 *             release, archive that release, and see the document survive.
 *   Docs 7/8  each release has a "Release plan" document parented to the
 *             release, and the plan carries revisions marked as Jovie's.
 *
 * Runs against the canary/staging host with the onboarding-robot custody:
 * a fresh per-run robot user completes onboarding with the deterministic
 * fixture artist, and the Spotify import seeds the catalog of releases the
 * journey attaches documents to. Every step records a prod-cert receipt
 * (`certStep`) whose summary names the oracle string that must be visible;
 * missing UI, missing catalog state and missing custody all fail closed —
 * a named red, never a silent skip.
 *
 * Docs 7/8 note: PR #27952 shipped the event mapper only; the per-release
 * plan document is seeded by a remaining slice (see that PR's "Remaining
 * slices"). Until that lands, the docs-7 steps below are the fail-closed
 * guardrail and are EXPECTED to red — that red is the journey proving the
 * acceptance is not yet verifiable on staging, not a flake.
 *
 * Deletion note: the robot's catalog releases are Spotify-ingested, so the
 * app archives them (ConfirmDialog confirm button 'Archive') instead of
 * hard-deleting. Archive only sets discog_releases.deleted_at; the
 * creator_documents.release_id FK fires on hard delete, so the surviving
 * document keeps its attachment row — the 5/8 close-out oracle is that the
 * document survives in the Library with its editor open.
 */

import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import {
  completeOnboardingV2,
  DEFAULT_ONBOARDING_SPOTIFY_ARTIST,
  ensureDbUser,
  hasRealEnv,
  interceptTrackingCalls,
  onboardingProfileIsReady,
  waitForSpotifyImport,
} from './helpers/e2e-helpers';
import {
  authenticateOnboardingRobotUser,
  buildOnboardingRobotHandle,
  buildOnboardingRobotRunId,
  cleanupOnboardingRobotUser,
  createOnboardingRobotUser,
  installOnboardingAnalyticsCapture,
  type OnboardingRobotUser,
  shouldUseProductionRobotAuth,
  syntheticRobotAuthUnavailableReason,
} from './helpers/onboarding-robot';
import { certStep, certStepBlocked } from './utils/prod-cert-steps';

/** Surface id for the prod-cert receipts written by each step. */
const SURFACE = 'docs';

function docsStep(id: string, check: () => Promise<string>) {
  return certStep(SURFACE, id, check, oracle => oracle);
}

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial' });
test.setTimeout(420_000);

/** The document editor sidebar (EntitySidebarShell) the Library opens. */
function documentEditor(page: Page) {
  return page.locator('[aria-label="Private Creator Document" i]');
}

/** Fail closed when the run lacks the custody the robot journey requires. */
function requireRobotCustody(baseURL: string | undefined): void {
  if (!baseURL || new URL(baseURL).origin !== 'https://staging.jov.ie') {
    const detail =
      'The release documents journey requires https://staging.jov.ie';
    certStepBlocked(SURFACE, 'docs-custody', detail, 'environment');
    throw new Error(detail);
  }

  const productionBlock = syntheticRobotAuthUnavailableReason({
    BASE_URL: baseURL,
    E2E_ENVIRONMENT: process.env.E2E_ENVIRONMENT,
  });
  if (productionBlock) {
    certStepBlocked(SURFACE, 'docs-custody', productionBlock, 'environment');
    throw new Error(productionBlock);
  }
  if (!hasRealEnv()) {
    const detail =
      'Real Clerk/DB env vars not configured; the staging documents journey cannot authenticate';
    certStepBlocked(SURFACE, 'docs-custody', detail, 'environment');
    throw new Error(detail);
  }
  if (!shouldUseProductionRobotAuth()) {
    const detail =
      'E2E_SYNTHETIC_MODE/E2E_PROD_SIGNUP_EMAIL_BASE not configured; the staging documents journey refuses to run on local Clerk test doubles';
    certStepBlocked(SURFACE, 'docs-custody', detail, 'environment');
    throw new Error(detail);
  }
}

/** Titles of the Work tiles, read from their `View <title>` focus button. */
async function workItemTitles(page: Page): Promise<string[]> {
  const tiles = page.locator('[data-library-item-id]');
  const count = await tiles.count();
  const titles: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const label = await tiles
      .nth(index)
      .locator('[data-library-item-focus]')
      .getAttribute('aria-label');
    const match = label?.match(/^View (.+)$/u);
    if (match?.[1]) titles.push(match[1]);
  }
  return titles;
}

/** Open a Work item's inspector by its exact `View <title>` label. */
async function openWorkItem(page: Page, title: string): Promise<void> {
  await page
    .getByRole('button', { name: `View ${title}`, exact: true })
    .click();
  await expect(
    page.getByTestId('library-asset-entity-header'),
    'oracle: the Work inspector opened for the release'
  ).toBeVisible({ timeout: 30_000 });
}

/** The Documents panel inside an open release inspector. */
function documentsPanel(page: Page) {
  return page
    .locator('section')
    .filter({ has: page.getByText('Documents', { exact: true }) })
    .filter({
      has: page.getByRole('button', {
        name: /^(New Document|Create Document)$/u,
      }),
    });
}

test('docs staging journey: release documents (5/8) and the release plan (7/8)', async ({
  baseURL,
  page,
}, testInfo) => {
  requireRobotCustody(baseURL);

  const runId = buildOnboardingRobotRunId(
    `docs-${Date.now().toString(36)}-${testInfo.workerIndex}`
  );
  let robotUser: OnboardingRobotUser | null = null;
  const documentTitle = `Docs 5/8 journey ${runId}`;

  try {
    await installOnboardingAnalyticsCapture(page);
    await interceptTrackingCalls(page);

    // --- Provision a fresh robot creator with an imported catalog ---------
    const createdUser = await createOnboardingRobotUser(page, runId);
    const handle = buildOnboardingRobotHandle(runId, createdUser.clerkUserId);
    const user = { ...createdUser, handle };
    robotUser = user;

    await ensureDbUser(robotUser.clerkUserId, robotUser.email, {
      clearRateLimits: false,
    });
    await docsStep('docs-authenticate-robot', async () => {
      await authenticateOnboardingRobotUser(page, user);
      await page.goto(
        `${APP_ROUTES.ONBOARDING}?handle=${encodeURIComponent(handle)}`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(
        page.getByTestId('onboarding-form-wrapper'),
        'oracle: the signed-in robot sees the onboarding form'
      ).toBeVisible({ timeout: 30_000 });
      return 'oracle: the signed-in robot sees the onboarding form';
    });
    await completeOnboardingV2(page, DEFAULT_ONBOARDING_SPOTIFY_ARTIST.url, {
      clerkUserId: robotUser.clerkUserId,
      expectedHandle: handle,
    });
    const importState = await waitForSpotifyImport(robotUser.clerkUserId);
    await docsStep('docs-provision-robot-catalog', async () => {
      expect(onboardingProfileIsReady(importState)).toBe(true);
      return 'oracle: onboarding robot profile is ready with an imported Spotify catalog';
    });

    // --- Docs 5/8 step 1: Work lists the imported releases ---------------
    await docsStep('docs-5-work-lists-releases', async () => {
      await page.goto(APP_ROUTES.LIBRARY, { waitUntil: 'domcontentloaded' });
      await expect(
        page.getByTestId('library-surface'),
        'oracle: the Work surface (library-surface) renders'
      ).toBeVisible({ timeout: 30_000 });
      await expect(
        page.getByTestId('library-workspace-empty-state'),
        'oracle failed: Work shows "No Work Yet" — the robot catalog import produced no releases to attach documents to'
      ).toHaveCount(0);
      const titles = await workItemTitles(page);
      expect(
        titles.length,
        'oracle: Work renders at least one imported release item'
      ).toBeGreaterThan(0);
      return 'oracle: Work renders with at least one imported release item';
    });

    // --- Docs 5/8 step 2: a release inspector shows its Documents section -
    let releaseATitle: string | null = null;
    let releaseBTitle: string | null = null;
    await docsStep('docs-5-release-inspector-documents-section', async () => {
      const titles = await workItemTitles(page);
      if (titles.length < 2) {
        throw new Error(
          `oracle failed: the move step needs at least two releases in Work; found ${titles.length}`
        );
      }
      for (const title of titles.slice(0, 5)) {
        await openWorkItem(page, title);
        const documentsHeading = page
          .getByText('Documents', { exact: true })
          .first();
        if (await documentsHeading.isVisible()) {
          releaseATitle = title;
          releaseBTitle = titles.find(candidate => candidate !== title) ?? null;
          return `oracle: the release inspector shows its "Documents" section for "${title}"`;
        }
      }
      throw new Error(
        'oracle failed: no release item in Work exposed a "Documents" inspector section (documentsVisible gate never opened)'
      );
    });

    // --- Docs 5/8 step 3: create a document from the release inspector ----
    const documentId = await certStep(
      SURFACE,
      'docs-5-create-document-from-release',
      async (): Promise<string> => {
        const panel = documentsPanel(page);
        await panel.getByRole('button', { name: 'New Document' }).click();
        await panel.getByRole('textbox', { name: 'Title' }).fill(documentTitle);
        await panel
          .getByRole('textbox', { name: 'Idea' })
          .fill('A first pass drafted by the staging documents journey.');
        await panel.getByRole('button', { name: 'Create Document' }).click();
        await page.waitForURL(/\/app\/library\?document=/u, {
          timeout: 30_000,
        });
        const id = new URL(page.url()).searchParams.get('document') ?? '';
        expect(
          id,
          'oracle: the release panel redirected to the new Library document'
        ).not.toBe('');
        return id;
      },
      id =>
        `oracle: "New Document" → Title/Idea → "Create Document" landed on /app/library?document=${id}`
    );

    // --- Docs 5/8 step 4: the document is listed on release and Library ---
    await docsStep(
      'docs-5-document-listed-on-release-and-library',
      async () => {
        // On the release that owns it: its Documents panel lists the doc.
        await page.goto(APP_ROUTES.LIBRARY, { waitUntil: 'domcontentloaded' });
        await openWorkItem(page, releaseATitle ?? '');
        await expect(
          documentsPanel(page).getByRole('link', { name: documentTitle }),
          'oracle: the release inspector lists the new document newest-first with its title'
        ).toBeVisible({ timeout: 30_000 });
        // And the Library list shows it too (the list renders buttons whose
        // accessible name starts with the document title).
        await page.goto(`${APP_ROUTES.LIBRARY}?document=${documentId}`, {
          waitUntil: 'domcontentloaded',
        });
        await expect(
          page.getByRole('button', { name: documentTitle }).first(),
          'oracle: the Library list shows the document'
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          documentEditor(page),
          'oracle: the document editor opened for the created document'
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          documentEditor(page).getByRole('button', { name: 'Change Release' }),
          'oracle: the document editor shows the release attachment control for its parent release'
        ).toBeVisible({ timeout: 30_000 });
        return 'oracle: the document is listed on its release and in the Library';
      }
    );

    // --- Docs 5/8 step 5: move the document to another release ------------
    await docsStep('docs-5-move-document-to-another-release', async () => {
      if (!releaseBTitle) {
        throw new Error(
          'oracle failed: no second release was resolved for the move step'
        );
      }
      await page.goto(`${APP_ROUTES.LIBRARY}?document=${documentId}`, {
        waitUntil: 'domcontentloaded',
      });
      const editor = documentEditor(page);
      await editor.getByRole('button', { name: 'Change Release' }).click();
      const releaseSelect = editor.getByRole('combobox', {
        name: 'Release',
      });
      await expect(
        releaseSelect,
        'oracle: "Change Release" opens the release picker combobox'
      ).toBeVisible({ timeout: 30_000 });
      const [moveResponse] = await Promise.all([
        page.waitForResponse(
          response =>
            new URL(response.url()).pathname ===
              '/api/library/documents/releases' &&
            response.request().method() === 'PATCH'
        ),
        releaseSelect.selectOption({ label: releaseBTitle }),
      ]);
      expect(moveResponse.ok(), 'oracle: the release move was saved').toBe(
        true
      );
      await expect(
        editor.getByRole('alert'),
        'oracle: the picker reports no failure after the move'
      ).toHaveCount(0);
      // Reload and prove the attachment persisted to the new release.
      await page.reload({ waitUntil: 'domcontentloaded' });
      await documentEditor(page)
        .getByRole('button', { name: 'Change Release' })
        .click();
      const persisted = documentEditor(page).getByRole('combobox', {
        name: 'Release',
      });
      await expect(persisted).toBeVisible({ timeout: 30_000 });
      const value = await persisted.inputValue();
      const selectedLabel = await persisted
        .locator(`option[value="${value}"]`)
        .textContent();
      expect(
        selectedLabel?.trim(),
        'oracle: after reload the document is still attached to the target release'
      ).toBe(releaseBTitle);
      return `oracle: the document moved to "${releaseBTitle}" and the attachment persisted`;
    });

    // --- Docs 5/8 step 6: delete the release; the document survives -------
    await docsStep(
      'docs-5-archived-release-leaves-document-standing',
      async () => {
        if (!releaseBTitle) {
          throw new Error(
            'oracle failed: no second release was resolved for the delete step'
          );
        }
        await page.goto(APP_ROUTES.RELEASES, { waitUntil: 'domcontentloaded' });
        const releaseList = page.getByRole('list', { name: 'Releases' });
        await expect(
          releaseList,
          'oracle: the releases dashboard lists the robot catalog'
        ).toBeVisible({ timeout: 30_000 });
        const targetRow = releaseList
          .getByRole('listitem')
          .filter({ hasText: releaseBTitle })
          .first();
        await targetRow
          .getByRole('button', { name: /^Release actions for / })
          .click();
        // The shared menu says Delete Release. Imported releases present
        // an Archive confirmation, which is the only mutation allowed here.
        const deleteItem = page.getByRole('menuitem', {
          name: 'Delete Release',
          exact: true,
        });
        await expect(
          deleteItem,
          'oracle failed: no "Delete Release" action in the imported release menu'
        ).toBeVisible({ timeout: 30_000 });
        await deleteItem.click();
        const confirm = page
          .getByRole('alertdialog', { name: `Archive "${releaseBTitle}"?` })
          .getByRole('button', { name: 'Archive', exact: true });
        await expect(
          confirm,
          'oracle: the release flow asks for confirmation before archiving'
        ).toBeVisible({ timeout: 30_000 });
        await confirm.click();
        await expect(
          releaseList.getByRole('listitem').filter({ hasText: releaseBTitle }),
          'oracle: the archived release left the releases list'
        ).toHaveCount(0, { timeout: 30_000 });
        // The document outlives its parent: it still opens in the Library
        // editor with its content (archive keeps the attachment row; a hard
        // delete would detach it — either way the document stands).
        await page.goto(`${APP_ROUTES.LIBRARY}?document=${documentId}`, {
          waitUntil: 'domcontentloaded',
        });
        await expect(
          page.getByRole('button', { name: documentTitle }).first(),
          'oracle: archiving the release left the document standing in the Library'
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          documentEditor(page),
          'oracle: the surviving document still opens in its editor'
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          documentEditor(page).getByRole('textbox', { name: 'Document Title' }),
          'oracle: the surviving editor retains the created document title'
        ).toHaveValue(documentTitle);
        return 'oracle: archiving the parent release left the Library document standing and openable';
      }
    );
    // --- Docs 7/8 step 1: the release owns a "Release plan" document ------
    // Expected red until JOV-16788's remaining slice seeds one plan document
    // per release (the #27952 event mapper has no runtime callers yet).
    await docsStep('docs-7-release-plan-document-exists', async () => {
      await page.goto(APP_ROUTES.LIBRARY, { waitUntil: 'domcontentloaded' });
      await openWorkItem(page, releaseATitle ?? '');
      await expect(
        documentsPanel(page).getByRole('link', {
          name: 'Release plan',
          exact: true,
        }),
        'oracle failed: the release has no "Release plan" document parented to it yet (JOV-16788 remaining slice has not landed)'
      ).toBeVisible({ timeout: 30_000 });
      return 'oracle: the release inspector lists its "Release plan" document';
    });

    // --- Docs 7/8 step 2: plan revisions are marked as Jovie's ------------
    // Scoped to the document editor sidebar so shell branding can never
    // satisfy the oracle: the 'Jovie' authorship label must appear inside
    // the plan document's own editor surface.
    await docsStep('docs-7-plan-revision-marked-as-jovies', async () => {
      await documentsPanel(page)
        .getByRole('link', { name: 'Release plan', exact: true })
        .click();
      await expect(page).toHaveURL(/\/app\/library\?document=/u, {
        timeout: 30_000,
      });
      await expect(
        documentEditor(page).getByText('Jovie', { exact: true }),
        'oracle failed: the plan document editor shows no revision authored by Jovie (authored-revision mapping has not landed)'
      ).toBeVisible({ timeout: 30_000 });
      return 'oracle: the plan document editor exposes a revision attributed to Jovie';
    });
  } finally {
    if (robotUser) {
      try {
        await cleanupOnboardingRobotUser(robotUser);
      } catch (cleanupError) {
        console.error(
          `[docs-journey] robot cleanup failed for run ${runId}:`,
          cleanupError
        );
      }
    }
  }
});

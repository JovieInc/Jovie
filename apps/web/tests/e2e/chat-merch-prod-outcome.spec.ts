/**
 * Production outcome check: "make merch" in chat makes three designs
 * (JOV-14474).
 *
 * Tests passed while "make merch" in production chat made nothing (Nov 22):
 * every merge-time check mocked the step that broke. This spec asks the real
 * production chat, in a real browser, as the sanctioned chat-health canary,
 * and passes only when a new merch generation for that canary's profile ends
 * ready with three candidate designs in the database. A reply that only asks
 * a question, or a batch that fails, fails the run, and the scheduled job's
 * report step files the repair.
 *
 * Sign-in: Better Auth email OTP for the canary, read back from
 * `ba_verifications` (no inbox), exactly like `synthetic-chat-turn.spec.ts`.
 * Database access is read-only.
 *
 * Cost: one chat turn and three 1024px image generations per run, so the job
 * runs weekly and never retries (a retry would generate three more).
 *
 * Evidence: a screenshot of the chat after the designs land, written to
 * test-results/chat-merch-prod-outcome/after.png for the job's artifact.
 *
 * @canary @chat @merch
 */

import { mkdirSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { expect, test } from '@playwright/test';
import { PRODCERT_CHAT_HEALTH_CANARY_EMAIL } from '@/lib/synthetic/prodcert-identities';
import { waitForProductionAuthOtp } from './utils/production-auth-otp';

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ retries: 0 });

const BASE_URL =
  process.env.PLAYWRIGHT_TEST_BASE_URL ??
  process.env.BASE_URL ??
  'https://jov.ie';
const SCREENSHOT_DIR = 'test-results/chat-merch-prod-outcome';
/** Three image generations plus the turn; the merge-time check ends in seconds. */
const DESIGNS_TIMEOUT_MS = 180_000;
const POLL_MS = 3_000;

interface BatchRow {
  readonly id: string;
  readonly status: string;
  readonly candidates: number;
}

async function canaryProfileId(databaseUrl: string, email: string) {
  const rows = (await neon(databaseUrl)`
    SELECT cp.id
    FROM creator_profiles cp
    JOIN users u ON u.id = cp.user_id
    WHERE lower(u.email) = ${email.trim().toLowerCase()}
      AND u.deleted_at IS NULL
    ORDER BY cp.created_at ASC
    LIMIT 1
  `) as { id: string }[];
  if (!rows[0]) throw new Error('The chat-health canary owns no profile.');
  return rows[0].id;
}

/**
 * Confirmed catalog titles the merch rights gate can use. With none, chat is
 * meant to ask for a title instead of generating, so the run says so plainly.
 */
async function catalogTitleCount(databaseUrl: string, profileId: string) {
  const rows = (await neon(databaseUrl)`
    SELECT count(*)::int AS n
    FROM discog_releases
    WHERE creator_profile_id = ${profileId} AND deleted_at IS NULL
  `) as { n: number }[];
  return rows[0]?.n ?? 0;
}

async function batchesSince(
  databaseUrl: string,
  profileId: string,
  since: Date
): Promise<BatchRow[]> {
  return (await neon(databaseUrl)`
    SELECT b.id, b.status::text AS status,
      (SELECT count(*)::int FROM merch_design_options o
        WHERE o.generation_batch_id = b.id AND o.status = 'candidate') AS candidates
    FROM merch_generation_batches b
    WHERE b.creator_profile_id = ${profileId}
      AND b.created_at >= ${since.toISOString()}
    ORDER BY b.created_at DESC
  `) as BatchRow[];
}

test.describe('Production chat outcome: make merch', () => {
  test('asking "make merch" saves three designs, not a question', async ({
    page,
  }) => {
    test.setTimeout(DESIGNS_TIMEOUT_MS + 60_000);
    const databaseUrl = process.env.DATABASE_URL ?? '';
    if (!databaseUrl) {
      // A silently skipped outcome check is the failure this spec exists for.
      throw new Error('Needs DATABASE_URL from Doppler jovie-web/prd.');
    }
    const email = PRODCERT_CHAT_HEALTH_CANARY_EMAIL;
    const origin = new URL(BASE_URL).origin;
    const api = page.context().request;
    const profileId = await canaryProfileId(databaseUrl, email);
    const catalogTitles = await catalogTitleCount(databaseUrl, profileId);
    console.log(`[merch-outcome] canary catalog titles: ${catalogTitles}`);

    try {
      const requestedAtMs = Date.now();
      const send = await api.post(
        `${origin}/api/auth/email-otp/send-verification-otp`,
        { data: { email, type: 'sign-in' }, headers: { origin } }
      );
      expect(send.ok(), `OTP send failed: HTTP ${send.status()}`).toBe(true);
      const otp = await waitForProductionAuthOtp({
        email,
        startedAtMs: requestedAtMs,
      });
      const signIn = await api.post(`${origin}/api/auth/sign-in/email-otp`, {
        data: { email, otp },
        headers: { origin },
      });
      expect(signIn.ok(), `OTP sign-in failed: HTTP ${signIn.status()}`).toBe(
        true
      );

      await page.goto(`${origin}/app/chat`, { waitUntil: 'domcontentloaded' });
      const composer = page.getByRole('textbox', {
        name: /chat message input/i,
      });
      await expect(composer).toBeEditable({ timeout: 60_000 });

      // Small clock-skew allowance between the runner and the database.
      const askedAt = new Date(Date.now() - 30_000);
      await composer.fill('make merch');
      await composer.press('Enter');

      // Wait for the generation to settle; a timeout falls through to the
      // assertions below so the run still records the screenshot and reply.
      const seen: { latest?: BatchRow } = {};
      await expect
        .poll(
          async () => {
            [seen.latest] = await batchesSince(databaseUrl, profileId, askedAt);
            return seen.latest?.status ?? 'none';
          },
          { timeout: DESIGNS_TIMEOUT_MS, intervals: [POLL_MS] }
        )
        .not.toMatch(/^(none|generating)$/)
        .catch(() => undefined);

      // Let the reply and designs render before the evidence shot.
      await page
        .waitForLoadState('networkidle', { timeout: 15_000 })
        .catch(() => undefined);
      mkdirSync(SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({ path: `${SCREENSHOT_DIR}/after.png` });

      const reply = (
        (await page
          .locator('[data-role="assistant"]')
          .last()
          .innerText({ timeout: 5_000 })
          .catch(() => '')) || ''
      )
        .replace(/\s+/g, ' ')
        .slice(0, 300);
      console.log(`[merch-outcome] last reply: ${reply || '(none)'}`);

      const { latest } = seen;
      expect(
        latest,
        catalogTitles === 0
          ? 'Chat made no merch generation, and the canary has no catalog title for the rights gate to use'
          : `Chat made no merch generation: it answered without acting. Reply: ${reply || '(none)'}`
      ).toBeDefined();
      expect(latest?.status, 'The merch generation did not finish').toBe(
        'ready'
      );
      expect(latest?.candidates, 'Expected three candidate designs').toBe(3);
    } finally {
      await api
        .post(`${origin}/api/auth/sign-out`, { data: {}, headers: { origin } })
        .catch(() => null);
    }
  });
});

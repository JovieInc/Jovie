import { neon } from '@neondatabase/serverless';
import { ENVELOPE_PREFIX, emailOtpAtRest } from '@/lib/auth/ba-secret-keys';
import {
  isProdcertCanaryEmail,
  newProdcertUserEmail,
} from '@/lib/synthetic/prodcert-identities';

const OTP_PATTERN = /^\d{6}$/;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const MAX_CLOCK_SKEW_MS = 30_000;
const MAX_ALLOWED_ATTEMPTS = 5;

interface ProductionAuthOtpEnvironment {
  readonly DATABASE_URL?: string;
  readonly BETTER_AUTH_SECRET?: string;
  readonly BETTER_AUTH_SECRETS?: string;
}

/**
 * Turns the stored code into the plaintext code. Defaults to the product's
 * own `emailOtpAtRest.decrypt`, so this reader can never drift from how
 * Better Auth stores sign-in codes (Dec 12 regression: #28912 encrypted
 * codes at rest and this reader kept parsing plaintext, timing out every
 * production release until it was fixed).
 */
export type DecryptStoredProductionAuthOtp = (
  stored: string
) => Promise<string>;

export const ENCRYPTED_OTP_SECRET_MISSING =
  'Production Better Auth OTP retrieval found an encrypted sign-in code but BETTER_AUTH_SECRET or BETTER_AUTH_SECRETS is not set for this step.';

function hasBetterAuthSecret(environment: ProductionAuthOtpEnvironment) {
  return Boolean(
    environment.BETTER_AUTH_SECRET?.trim() ||
      environment.BETTER_AUTH_SECRETS?.trim()
  );
}

export interface ProductionAuthOtpRecord {
  readonly value: string;
  readonly created_at: Date | string;
  readonly expires_at: Date | string;
}

type LoadProductionAuthOtpRecord = (
  email: string,
  startedAtMs: number
) => Promise<ProductionAuthOtpRecord | null>;

export function buildSignInVerificationIdentifier(email: string): string {
  return `sign-in-otp-${email.trim().toLowerCase()}`;
}

/**
 * Production canary addresses (JOV-9625) come from one lib module so the OTP
 * reader and the /start passage token accept exactly the same identities.
 */
export { newProdcertUserEmail };

export function isProductionCanaryOtpEmail(email: string): boolean {
  return isProdcertCanaryEmail(email);
}

export async function extractProductionAuthOtp(
  record: ProductionAuthOtpRecord,
  startedAtMs: number,
  nowMs = Date.now(),
  decryptStoredOtp: DecryptStoredProductionAuthOtp = emailOtpAtRest.decrypt
): Promise<string | null> {
  const createdAtMs = new Date(record.created_at).getTime();
  const expiresAtMs = new Date(record.expires_at).getTime();
  if (
    !Number.isFinite(createdAtMs) ||
    !Number.isFinite(expiresAtMs) ||
    createdAtMs < startedAtMs - MAX_CLOCK_SKEW_MS ||
    expiresAtMs <= nowMs
  ) {
    return null;
  }

  // Better Auth stores `${storedOtp}:${attempts}`; storedOtp may be a `$ba$`
  // envelope that itself contains colons, so split at the last one.
  const separatorIndex = record.value.lastIndexOf(':');
  if (separatorIndex <= 0) return null;

  const storedOtp = record.value.slice(0, separatorIndex);
  const attempts = record.value.slice(separatorIndex + 1);
  if (!/^\d+$/.test(attempts) || Number(attempts) >= MAX_ALLOWED_ATTEMPTS) {
    return null;
  }

  const otp = await decryptStoredOtp(storedOtp);
  return OTP_PATTERN.test(otp) ? otp : null;
}

function createProductionAuthOtpLoader(
  environment: ProductionAuthOtpEnvironment
): LoadProductionAuthOtpRecord {
  const databaseUrl = environment.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      'Production Better Auth OTP retrieval requires DATABASE_URL.'
    );
  }
  const sql = neon(databaseUrl);

  return async (email, startedAtMs) => {
    const identifier = buildSignInVerificationIdentifier(email);
    const freshAfter = new Date(startedAtMs - MAX_CLOCK_SKEW_MS);
    const rows = await sql`
      SELECT value, created_at, expires_at
      FROM ba_verifications
      WHERE identifier = ${identifier}
        AND created_at >= ${freshAfter}
        AND expires_at > now()
      ORDER BY created_at DESC
      LIMIT 1
    `;

    return (rows[0] as ProductionAuthOtpRecord | undefined) ?? null;
  };
}

export async function waitForProductionAuthOtp({
  email,
  startedAtMs,
  environment = process.env as ProductionAuthOtpEnvironment,
  loadRecord,
  decryptStoredOtp = emailOtpAtRest.decrypt,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
}: {
  readonly email: string;
  readonly startedAtMs: number;
  readonly environment?: ProductionAuthOtpEnvironment;
  readonly loadRecord?: LoadProductionAuthOtpRecord;
  readonly decryptStoredOtp?: DecryptStoredProductionAuthOtp;
  readonly timeoutMs?: number;
  readonly pollIntervalMs?: number;
}): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isProductionCanaryOtpEmail(normalizedEmail)) {
    throw new Error(
      'Production Better Auth OTP retrieval refused a non-smoke identity.'
    );
  }

  const resolvedLoadRecord =
    loadRecord ?? createProductionAuthOtpLoader(environment);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const record = await resolvedLoadRecord(normalizedEmail, startedAtMs);
    if (record) {
      // Fail loud, not by timeout: an encrypted code with no key to read it
      // is a config error in this step, never a slow email.
      if (
        record.value.startsWith(ENVELOPE_PREFIX) &&
        decryptStoredOtp === emailOtpAtRest.decrypt &&
        !hasBetterAuthSecret(environment)
      ) {
        throw new Error(ENCRYPTED_OTP_SECRET_MISSING);
      }
      const otp = await extractProductionAuthOtp(
        record,
        startedAtMs,
        Date.now(),
        decryptStoredOtp
      );
      if (otp) return otp;
    }
    await new Promise(resolve => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    'Timed out waiting for a fresh Better Auth production sign-in code.'
  );
}

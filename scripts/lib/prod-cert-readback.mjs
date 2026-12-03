/** A local verdict cannot close certification until the persisted reader agrees. */
import { createHash } from 'node:crypto';
import { exercisedChecks } from './prod-cert-evidence.mjs';

const ordered = rows =>
  [...rows].sort((a, b) =>
    String(a.id ?? a.surface).localeCompare(String(b.id ?? b.surface))
  );
const identity = value =>
  value
    ? {
        environment: value.environment,
        appSha: value.appSha,
        harnessSha: value.harnessSha,
        deploymentId: value.deploymentId,
        origin: value.origin,
      }
    : null;
const checkProof = check => ({
  id: check.id,
  status: check.status,
  startedAt: check.startedAt,
  endedAt: check.endedAt,
  evidence: identity(check.evidence),
  failureClass: check.failureClass ?? null,
});
const surfaceProof = receipt => ({
  surface: receipt.surface,
  sha: receipt.sha,
  status: receipt.status,
  deploymentId: receipt.deploymentId ?? null,
  carriedFrom: receipt.carriedFrom
    ? {
        sha: receipt.carriedFrom.sha,
        endedAt: receipt.carriedFrom.endedAt,
        runUrl: receipt.carriedFrom.runUrl,
      }
    : null,
  checks: ordered(exercisedChecks(receipt.checks).map(checkProof)),
});
const functionalProof = verdict => ({
  contract: verdict?.contract,
  servedSha: verdict?.servedSha,
  certified: verdict?.certified,
  total: verdict?.scoreboard?.total,
  counts: Object.fromEntries(
    ['total', 'passed', 'failed', 'blocked', 'uncovered', 'other'].map(key => [
      key,
      verdict?.scoreboard?.counts?.[key],
    ])
  ),
  notGreen: ordered(verdict?.notGreen ?? []),
  casesNotGreen: ordered(
    (verdict?.casesNotGreen ?? []).map(row => ({
      id: row.id,
      status: row.status,
    }))
  ),
  cases: ordered(
    (verdict?.scoreboard?.cases ?? []).map(row => ({
      id: row.id,
      status: row.status,
      surface: row.surface,
      checkId: row.checkId,
      evidence: identity(row.evidence),
      supportingChecks: ordered(
        (row.supportingChecks ?? []).map(check => ({
          id: check.id,
          status: check.status,
          evidence: identity(check.evidence),
        }))
      ),
    }))
  ),
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Compare the complete functional contract and each persisted named observation. */
export function verifyLedgerReadback(verdict, receipts, body) {
  if (body?.ledger !== 'present' || body.servedSha !== verdict.servedSha)
    throw new Error(
      'ledger readback does not identify the expected served release'
    );
  if (!same(functionalProof(verdict), functionalProof(body.certificate)))
    throw new Error(
      'ledger readback certificate disagrees with the produced functional proof'
    );
  const expected = ordered(receipts.map(surfaceProof));
  const actual = ordered(
    receipts.map(receipt => {
      const latest = body.surfaces?.[receipt.surface]?.latest;
      if (!latest)
        throw new Error(
          `ledger readback has no latest proof for ${receipt.surface}`
        );
      return surfaceProof({ ...latest, surface: receipt.surface });
    })
  );
  if (!same(expected, actual))
    throw new Error(
      'ledger readback check identity or observation timestamps disagree with the posted run'
    );
  return {
    status: 'passed',
    servedSha: body.servedSha,
    generatedAt: body.generatedAt ?? null,
    certificate: body.certificate,
    checkIdentityDigest: createHash('sha256')
      .update(JSON.stringify(actual))
      .digest('hex'),
  };
}

export function confirmedCertificate(verdict, readback) {
  return (
    readback?.status === 'passed' &&
    /^[0-9a-f]{64}$/u.test(readback.checkIdentityDigest ?? '') &&
    same(functionalProof(verdict), functionalProof(readback.certificate))
  );
}

/** Write first, then independently GET the same API the dashboard reads. */
export async function persistAndReadback({
  receipts,
  judged,
  verdict,
  origin,
  post,
  fetchImpl = fetch,
  secret = process.env.CRON_SECRET,
}) {
  if (!secret)
    throw new Error('CRON_SECRET is not set; cannot verify ledger readback');
  const posted = await post(receipts, origin);
  const response = await fetchImpl(
    new URL('/api/internal/ovie/golden-path-evidence', origin),
    {
      headers: {
        authorization: `Bearer ${secret}`,
        'cache-control': 'no-cache',
      },
      cache: 'no-store',
    }
  );
  if (!response.ok) throw new Error(`ledger readback HTTP ${response.status}`);
  const body = await response.json();
  return { posted, readback: verifyLedgerReadback(verdict, judged, body) };
}

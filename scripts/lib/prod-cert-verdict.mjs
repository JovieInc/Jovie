import { qualifyCheck, surfaceEvidenceProblem } from './prod-cert-evidence.mjs';
import { coneScoreboard } from './prod-cone-cases.mjs';

/**
 * One verdict for everything that depends on the production golden path
 * (recovery email gate, marketplace listing, launch certification): every
 * surface passed, or carried a pass forward, on the served SHA. A
 * certification belongs to its release and never ages out (JOV-14402).
 * @param {any[]} receipts
 * @param {{ servedSha: string }} options
 * @param {readonly string[]} surfaceIds
 */
export function releaseVerdict(receipts, { servedSha }, surfaceIds) {
  const bySurface = new Map(receipts.map(r => [r.surface, r]));
  const notGreen = [];
  for (const surface of surfaceIds) {
    const r = bySurface.get(surface);
    if (!r) notGreen.push({ surface, why: 'no receipt' });
    else if (r.status !== 'passed') notGreen.push({ surface, why: r.status });
    else if (r.sha !== servedSha)
      notGreen.push({ surface, why: `passed on ${r.sha.slice(0, 8)}` });
    else {
      const problem = surfaceEvidenceProblem(r.checks, surface, {
        appSha: servedSha,
        deploymentId: r.deploymentId,
        carriedFrom: r.carriedFrom?.sha,
      });
      if (problem) notGreen.push({ surface, why: problem });
    }
  }
  const scoreboard = coneScoreboard(
    receipts.map(receipt => ({
      ...receipt,
      checks: (receipt.checks ?? []).map(check =>
        qualifyCheck(check, receipt.surface, {
          appSha: servedSha,
          deploymentId: receipt.deploymentId,
          carriedFrom: receipt.carriedFrom?.sha,
        })
      ),
    }))
  );
  const casesNotGreen = scoreboard.cases.filter(c => c.status !== 'passed');
  const visualSurfaces = surfaceIds.map(surface => {
    const looks = bySurface.get(surface)?.looks;
    return {
      surface,
      status: looks?.checks?.length ? looks.status : 'missing',
    };
  });
  return {
    contract: 'jovie.release-functional-certification/v1',
    certified: notGreen.length === 0 && casesNotGreen.length === 0,
    servedSha,
    notGreen,
    casesNotGreen,
    scoreboard,
    visual: {
      status: visualSurfaces.some(row => row.status === 'failed')
        ? 'failed'
        : visualSurfaces.every(row => row.status === 'passed')
          ? 'passed'
          : 'blocked',
      surfaces: visualSurfaces,
    },
  };
}

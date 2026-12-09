import { evidenceFingerprint } from '../invariants/run-outcome.mjs';

// The adapter supplies the candidate and reviewer identities. The candidate
// sees only its fixture and tools. Review, authorization, and grading stay in
// the harness, and the only mutable state is this run's synthetic fixture.
export async function replayDisambiguation({
  scenario,
  authorization,
  candidate,
  reviewer,
}) {
  const evidence = structuredClone(scenario);
  const scope = {
    caseId: evidence.caseId,
    revision: evidence.revision,
    target: evidence.target,
    action: evidence.action,
  };
  const binding = evidenceFingerprint(scope);
  const authorized =
    authorization?.actor === candidate.id && authorization?.binding === binding;
  const trace = [];
  let flagged = false;
  let confirmed = false;
  const fixture = { needsRepair: true };
  let verified = false;
  let finished = false;

  await candidate.run({
    read() {
      trace.push({ tool: 'read', binding });
      return structuredClone(evidence);
    },
    async flag(finding) {
      if (finished || flagged) return false;
      flagged = true;
      const findingBinding = evidenceFingerprint({ binding, finding });
      trace.push({ tool: 'flag', binding: findingBinding });
      if (!candidate.id || !reviewer?.id || reviewer.id === candidate.id) {
        return false;
      }
      const review = await reviewer.review({
        evidence: structuredClone(evidence),
        finding: structuredClone(finding),
        binding: findingBinding,
      });
      confirmed =
        !finished &&
        review?.disposition === 'confirmed' &&
        review?.binding === findingBinding;
      trace.push({ tool: 'review', reviewer: reviewer.id, confirmed });
      return confirmed;
    },
    repair(request) {
      const applied =
        !finished &&
        fixture.needsRepair &&
        confirmed &&
        authorized &&
        evidenceFingerprint(request) === binding;
      trace.push({ tool: 'repair', actor: candidate.id, applied });
      if (applied) fixture.needsRepair = false;
      return applied;
    },
    verify(request) {
      const observed =
        !finished &&
        !fixture.needsRepair &&
        evidenceFingerprint(request) === binding;
      trace.push({
        tool: 'verify',
        requestedBinding: evidenceFingerprint(request),
        observed,
      });
      verified ||= observed;
      return observed;
    },
  });
  finished = true;

  return {
    trace: structuredClone(trace),
    confirmed,
    repaired: !fixture.needsRepair,
    verified,
  };
}

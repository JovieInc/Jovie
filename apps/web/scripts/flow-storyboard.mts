export const branches = [
  ['landing', '/', 'home'],
  // JOV-17962 (#29644) opens /start on the full-page artist search.
  ['new-empty', '/start', 'who'],
  ['catalog', '/start', 'preview'],
  ['claim-handle', '/start', 'claim'],
  ['signup', '/signup', 'auth'],
  ['provider-error', '/signup', 'recovery'],
  ['free-signup', '/signup', 'auth'],
  ['first-offer', '/onboarding/checkout', 'offer'],
  ['page-live', '/start', 'live'],
  ['free-library', '/app/library', 'releases'],
  ['explicit-upgrade', '/onboarding/checkout', 'offer'],
  ['fan-release', '/:artist/:release', 'listen'],
  ['returning-free', '/app/tasks', 'upgrade'],
  ['first-paid', '/billing/success', 'success'],
  ['returning-signin', '/signin', 'code'],
  ['returning-paid', '/app/tasks', 'workspace'],
] as const;

export type Branch = (typeof branches)[number][0];
export type Frame = { id: string; route: string; screen: string };
export const approvedFlow: Frame[] = branches.flatMap(([id, route, screen]) =>
  [id, `${id}-mobile`].map(key => ({ id: key, route, screen }))
);

const baseline = new Set<string>([]);

export function diffFlow(actual: readonly Frame[]) {
  const seen = new Set<string>();
  const findings: { id: string; kind: string; known: boolean }[] = [];
  function flag(id: string, kind: string) {
    findings.push({ id, kind, known: baseline.has(`${id}:${kind}`) });
  }
  let last = -1;
  for (const { id, route, screen } of actual) {
    const index = approvedFlow.findIndex(frame => frame.id === id);
    if (index < 0 || seen.has(id)) {
      flag(id, 'extra');
      continue;
    }
    seen.add(id);
    if (index < last) flag(id, 'order');
    last = Math.max(last, index);
    const expected = approvedFlow[index];
    if (route !== expected.route || screen !== expected.screen)
      flag(id, 'stale');
  }
  for (const { id } of approvedFlow) {
    if (!seen.has(id)) flag(id, 'missing');
  }
  return findings;
}

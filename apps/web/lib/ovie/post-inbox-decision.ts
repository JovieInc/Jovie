import { needsPasskeyStepUp } from '@/lib/auth/passkey-step-up-denial';
import type { inboxDecisionRequest } from './inbox-decision-request';

type InboxDecisionRequest = ReturnType<typeof inboxDecisionRequest>;

function send(request: InboxDecisionRequest): Promise<Response> {
  return fetch(request.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request.body),
  });
}

/**
 * The one way an inbox decision reaches its route. When the route refuses only
 * because this session has no live passkey step-up, ask for the passkey right
 * there and send the same decision once more, so one press records it. A
 * canceled or impossible passkey prompt rejects with `PasskeyStepUpError`.
 */
export async function postInboxDecision(
  request: InboxDecisionRequest
): Promise<Response> {
  const response = await send(request);
  if (!(await needsPasskeyStepUp(response))) return response;
  const { unlockWithPasskey } = await import(
    '@/lib/workspace-lock/unlock-with-passkey'
  );
  await unlockWithPasskey();
  return send(request);
}

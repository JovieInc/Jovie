import {
  type Response as ChatResponse,
  expect,
  type Page,
} from '@playwright/test';
import { parseJsonEventStream, uiMessageChunkSchema } from 'ai';

// A weekly limit can be delivered as ordinary assistant text (JOV-9625).
const PROD_REPLY_FAILURE_PATTERN =
  /reached your chat limit|out of messages|weekly (ai )?(message|chat) limit|message limit|application error|something went wrong|internal server error|could not verify your billing|temporarily limited|try again later|upgrade|quota/iu;

export async function readOnboardingSuggestion(body: string): Promise<string> {
  const stream = new Response(body).body;
  if (!stream) throw new Error('Empty onboarding stream');
  let text = '';
  let handle = '';
  let finished = false;
  for await (const chunk of parseJsonEventStream({
    stream,
    schema: uiMessageChunkSchema,
  })) {
    if (!chunk.success) throw new Error('Invalid onboarding stream');
    const part = chunk.value;
    if (
      part.type === 'error' ||
      part.type === 'abort' ||
      part.type === 'tool-output-error'
    ) {
      throw new Error('Onboarding stream failed');
    }
    if (part.type === 'text-delta') text += part.delta;
    if (part.type === 'finish') finished = part.finishReason === 'stop';
    if (part.type === 'tool-output-available') {
      const { output } = part;
      if (
        output &&
        typeof output === 'object' &&
        'action' in output &&
        output.action === 'check_handle' &&
        'handle' in output &&
        typeof output.handle === 'string'
      ) {
        handle = output.handle.trim();
      }
    }
  }
  if (!finished || text.trim().length < 2 || !handle) {
    throw new Error(
      'Incomplete onboarding reply: expected text, address and finish'
    );
  }
  if (PROD_REPLY_FAILURE_PATTERN.test(text)) {
    throw new Error('Onboarding returned a quota, upgrade or error message');
  }
  return handle;
}

// Start from scratch renders the assistant's suggestion in place of the
// transcript. The field is read-only while the first turn is pending.
export async function assertOnboardingFirstReply(
  page: Page,
  response: ChatResponse
) {
  if (response.headers()['x-chat-terminal-failure'])
    throw new Error('Onboarding returned a terminal failure');
  const address = page
    .getByTestId('onboarding-address-step')
    .getByRole('textbox', { name: 'Your Address', exact: true });
  await expect(address.and(page.locator(':read-write'))).toBeVisible({
    timeout: 60_000,
  });
  const handle = await readOnboardingSuggestion(await response.text());
  await expect(address).toHaveValue(handle, { timeout: 15_000 });
}

import type { PersistedToolEvent } from '@/lib/chat/tool-events';
import { isAdmissibleComputedFact } from '@/lib/proof/claim-time-proof';
import { PRESENCE_BUILD_TOOL_NAMES } from './constants';
import type { PresenceBuildFact } from './types';

const PRESENCE_TOOL_NAMES: ReadonlySet<string> = new Set(
  Object.values(PRESENCE_BUILD_TOOL_NAMES)
);

/** Raw addresses and storage words that older saved results still carry. */
const INTERNAL_VALUE = /^(?:https?:\/\/|artist\/|on file$)/iu;

/** What a new customer may read: a real finding, in words, never an address. */
export function customerFacts<T extends PresenceBuildFact>(
  facts: readonly T[] | undefined
): T[] {
  return (facts ?? []).filter(
    fact =>
      isAdmissibleComputedFact(fact) && !INTERNAL_VALUE.test(fact.value.trim())
  );
}

/**
 * First-chat results draw only when they hold something for the customer.
 * A step that is still looking, failed or found nothing draws nothing. Applied
 * on read, so conversations saved before this rule follow it too.
 */
export function isPresenceEventWorthShowing(
  event: PersistedToolEvent
): boolean {
  if (!PRESENCE_TOOL_NAMES.has(event.toolName)) return true;
  if (event.state !== 'succeeded') return false;
  if (typeof event.output !== 'object' || event.output === null) return false;
  const output = event.output as {
    empty?: unknown;
    facts?: unknown;
    href?: unknown;
    draftText?: unknown;
  };
  if (output.empty === true) return false;
  return (
    typeof output.draftText === 'string' ||
    typeof output.href === 'string' ||
    (Array.isArray(output.facts) && customerFacts(output.facts).length > 0)
  );
}

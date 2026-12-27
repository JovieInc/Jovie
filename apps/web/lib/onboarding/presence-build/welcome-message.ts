import {
  PRESENCE_BUILD_TOOL_NAMES,
  type PresenceBuildStepId,
} from './constants';

const PRESENCE_TOOL_NAMES: ReadonlySet<string> = new Set(
  Object.values(
    PRESENCE_BUILD_TOOL_NAMES satisfies Record<PresenceBuildStepId, string>
  )
);

/**
 * The first message of a new customer's first chat. Its setup steps run behind
 * it and are never drawn one by one: the finished page is the result.
 */
export function isWelcomePageMessage(
  parts: readonly { readonly type: string; readonly toolName?: unknown }[]
): boolean {
  return parts.some(
    part =>
      typeof part.toolName === 'string' &&
      PRESENCE_TOOL_NAMES.has(part.toolName)
  );
}

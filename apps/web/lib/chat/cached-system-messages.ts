import type { SystemModelMessage } from 'ai';
import type { SystemPromptParts } from '@/lib/chat/system-prompt';

/**
 * The stable prompt goes first with an Anthropic cache breakpoint, so tools
 * plus the stable prompt are read from cache on later turns. Per-turn context
 * follows as a separate, uncached system block.
 */
export function buildCachedSystemMessages(
  parts: SystemPromptParts
): SystemModelMessage[] {
  const messages: SystemModelMessage[] = [
    {
      role: 'system',
      content: parts.stable,
      providerOptions: {
        anthropic: { cacheControl: { type: 'ephemeral' } },
      },
    },
  ];
  if (parts.dynamic) {
    messages.push({ role: 'system', content: parts.dynamic });
  }
  return messages;
}

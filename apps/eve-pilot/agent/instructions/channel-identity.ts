import {
  type DynamicContext,
  defineDynamic,
  defineInstructions,
} from 'eve/instructions';
import { bindEvePilotIdentity } from '../select-identity';

const CHANNEL_SOURCES = new Set(['imessage', 'telegram']);

/**
 * Photon and Telegram bind their identity pack once per session as system
 * context. Channel `context` is appended to history as a user message, so
 * returning the pack from `onMessage` re-sent it on every message.
 */
export function channelIdentityInstructionsForAttributes(
  attributes: Readonly<Record<string, unknown>> | undefined
) {
  if (typeof attributes?.source !== 'string') return null;
  if (!CHANNEL_SOURCES.has(attributes.source)) return null;
  const identity = attributes.identity;
  if (identity !== 'jovie' && identity !== 'summer') return null;

  const { instructions } = bindEvePilotIdentity(identity);
  return instructions ? defineInstructions({ content: instructions }) : null;
}

/**
 * Reads the caller's identity once per session, as the session started, so a
 * later message can't move the session to another pack.
 */
export async function resolveChannelIdentityInstructions(
  ctx: Pick<DynamicContext, 'memo' | 'session'>
) {
  const attributes = await ctx.memo(
    ['channel-identity', ctx.session.id],
    () => {
      const current = ctx.session.auth.current?.attributes;
      return {
        source: typeof current?.source === 'string' ? current.source : null,
        identity:
          typeof current?.identity === 'string' ? current.identity : null,
      };
    }
  );
  return channelIdentityInstructionsForAttributes(attributes);
}

export default defineDynamic(resolveChannelIdentityInstructions);

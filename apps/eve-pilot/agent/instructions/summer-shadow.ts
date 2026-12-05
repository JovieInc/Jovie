import {
  type DynamicContext,
  defineDynamic,
  defineInstructions,
} from 'eve/instructions';
import { bindEvePilotIdentity } from '../select-identity';

export function summerShadowInstructionsForMetadata(
  metadata: Readonly<Record<string, unknown>> | undefined
) {
  if (
    metadata?.source !== 'ovie-summer-shadow' ||
    metadata.identity !== 'summer' ||
    metadata.dispatchAuthority !== 'none'
  ) {
    return null;
  }

  const summer = bindEvePilotIdentity('summer');
  return defineInstructions({ content: summer.instructions });
}

/**
 * Reads the shadow metadata of the request that started the session, once, so
 * a later request's metadata can't bind or drop the Summer pack mid-session.
 */
export async function resolveSummerShadowInstructions(
  ctx: Pick<DynamicContext, 'channel' | 'memo' | 'session'>
) {
  const metadata = await ctx.memo(['summer-shadow', ctx.session.id], () => {
    const current = ctx.channel.metadata;
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    return {
      source: text(current?.source),
      identity: text(current?.identity),
      dispatchAuthority: text(current?.dispatchAuthority),
    };
  });
  return summerShadowInstructionsForMetadata(metadata);
}

export default defineDynamic(resolveSummerShadowInstructions);

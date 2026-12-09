import { primaryNavigation } from '@/components/features/dashboard/dashboard-nav/config';
import { APP_ROUTES, buildLibraryViewRoute } from '@/constants/routes';
import registry from '@/data/surfaceIa/registry.json';
import {
  reduceGatewaySession,
  type VoiceGatewayState,
} from './realtime-session';

const routes =
  registry.surfaces.find(surface => surface.id === 'app')?.routes ?? [];

const destinations = [
  ...primaryNavigation.map(({ id, name, href }) => ({ id, name, href })),
  { id: 'releases', name: 'Releases', href: buildLibraryViewRoute('releases') },
  {
    id: 'account',
    name: 'Account settings',
    href: APP_ROUTES.SETTINGS_ACCOUNT,
  },
].filter(({ href }) => routes.includes(href.split('?')[0]));

export const voiceNavigationTool = {
  name: 'open_app_view',
  description:
    'Open a view only when the user clearly asks to go there. Ask one short question for unknown or ambiguous destinations. Decline requests to change data or open external sites. Read the tool result before confirming.',
  parameters: {
    type: 'object',
    properties: {
      target: { type: 'string', enum: destinations.map(({ id }) => id) },
    },
    required: ['target'],
    additionalProperties: false,
  },
} as const;

const clarify = {
  status: 'clarify',
  message: 'Which view would you like me to open?',
} as const;

export type VoiceNavigationResult =
  | typeof clarify
  | { status: 'failed' | 'opened'; message: string };

export function runVoiceNavigationTool({
  state,
  actionKey,
  args,
  navigate,
}: {
  state: VoiceGatewayState;
  actionKey: string;
  args: unknown;
  navigate: (href: string) => void;
}): { state: VoiceGatewayState; result: VoiceNavigationResult | null } {
  if (state.phase !== 'live' || state.mode !== 'full-duplex') {
    return { state, result: null };
  }

  const intent = reduceGatewaySession(state, {
    type: 'tool-intent',
    actionKey,
    tool: voiceNavigationTool.name,
  });
  if (intent === state) return { state, result: null };

  const destination =
    args &&
    typeof args === 'object' &&
    Object.keys(args).length === 1 &&
    Object.hasOwn(args, 'target') &&
    'target' in args
      ? destinations.find(({ id }) => id === args.target)
      : undefined;

  function complete(result: VoiceNavigationResult) {
    return {
      state: reduceGatewaySession(intent, {
        type: 'tool-result',
        actionKey,
        receiptId: actionKey,
      }),
      result,
    };
  }

  if (!destination) return complete(clarify);
  try {
    navigate(destination.href);
  } catch {
    const message = 'I couldn’t open that view.';
    return {
      state: reduceGatewaySession(intent, {
        type: 'tool-failure',
        actionKey,
        error: message,
      }),
      result: { status: 'failed', message },
    };
  }

  return complete({
    status: 'opened',
    message: `Opening ${destination.name}.`,
  });
}

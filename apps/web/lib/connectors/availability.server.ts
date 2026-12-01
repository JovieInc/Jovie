import 'server-only';

import { env } from '@/lib/env-server';
import { getConnectorDefinitions } from './registry';
import type { ConnectorAvailability, ConnectorProviderId } from './types';

/** Shared user copy for missing OAuth client setup. Never names env vars. */
export const CONNECTOR_DEPLOYMENT_SETUP_REASON =
  'Connection setup is unavailable. This connector cannot be connected yet.';

/** Only booleans, reason codes, and user copy cross the server boundary; never credentials. */
export function getConnectorAvailability(): Record<
  ConnectorProviderId,
  ConnectorAvailability
> {
  const configured = {
    google: Boolean(
      env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET
    ),
    youtube: Boolean(
      env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET
    ),
    spotify: Boolean(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET),
  };
  return Object.fromEntries(
    getConnectorDefinitions().map(definition => {
      const available = configured[definition.oauthBundle];
      return [
        definition.id,
        available
          ? { available: true }
          : {
              available: false,
              reason: CONNECTOR_DEPLOYMENT_SETUP_REASON,
              reasonCode: 'deployment_setup' as const,
            },
      ];
    })
  ) as Record<ConnectorProviderId, ConnectorAvailability>;
}

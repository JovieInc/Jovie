import { describe, expect, it } from 'vitest';
import {
  assertConnectorProviderId,
  CONNECTOR_DB_STATUS_IDS,
  CONNECTOR_PROVIDER_IDS,
  CONNECTOR_PROVIDERS,
  CONNECTOR_REGISTRY,
  connectorProviderSchema,
  GOOGLE_CONNECTOR_PROVIDERS,
  GOOGLE_OAUTH_SCOPE,
  getConnectorDefinition,
  getConnectorDefinitions,
  getOAuthScopesForBundle,
  isConnectorProviderId,
  YOUTUBE_CONNECTOR_PROVIDERS,
} from '@/lib/connectors/registry';
import {
  connectorProviderEnum,
  connectorStatusEnum,
} from '@/lib/db/schema/enums';

describe('connector provider registry', () => {
  it('derives provider types from the Drizzle connector_provider enum', () => {
    const enumValues = [...connectorProviderEnum.enumValues].sort();
    const runtimeValues = [...CONNECTOR_PROVIDER_IDS].sort();
    expect(runtimeValues).toEqual(enumValues);
    const oauthValues = Object.values(CONNECTOR_REGISTRY)
      .filter(definition => definition.transport === 'oauth')
      .map(definition => definition.id)
      .sort();
    expect(oauthValues).toEqual(enumValues);
  });

  it('derives DB status ids from the Drizzle connector_status enum', () => {
    const enumValues = [...connectorStatusEnum.enumValues].sort();
    const runtimeValues = [...CONNECTOR_DB_STATUS_IDS].sort();
    expect(runtimeValues).toEqual(enumValues);
  });

  it('registers every enum provider in CONNECTOR_REGISTRY', () => {
    for (const providerId of connectorProviderEnum.enumValues) {
      expect(CONNECTOR_REGISTRY[providerId]?.id).toBe(providerId);
    }
  });

  it('registers Google, Spotify, and YouTube providers', () => {
    const definitions = getConnectorDefinitions();
    expect(definitions.map(definition => definition.id)).toEqual([
      CONNECTOR_PROVIDERS.gmail,
      CONNECTOR_PROVIDERS.google_calendar,
      CONNECTOR_PROVIDERS.spotify,
      CONNECTOR_PROVIDERS.youtube,
    ]);
  });

  it('returns definitions by id', () => {
    expect(getConnectorDefinition(CONNECTOR_PROVIDERS.gmail).label).toBe(
      'Gmail'
    );
    expect(
      getConnectorDefinition(CONNECTOR_PROVIDERS.google_calendar).iconKey
    ).toBe('calendar');
    expect(
      getConnectorDefinition(CONNECTOR_PROVIDERS.youtube).oauthBundle
    ).toBe('youtube');
  });

  it('keeps Work placement and approved YouTube actions in the description', () => {
    const description = getConnectorDefinition(
      CONNECTOR_PROVIDERS.youtube
    ).description;

    expect(description).toContain('into Work');
    expect(description).toContain('change thumbnails after you approve them');
    expect(description).toContain('Reply to comments on YouTube.');
  });

  it('exposes oauth scopes, token handler, sync runner, and webhook key', () => {
    const gmail = getConnectorDefinition(CONNECTOR_PROVIDERS.gmail);
    expect(gmail.oauthScopes).toContain(GOOGLE_OAUTH_SCOPE.gmailReadonly);
    expect(gmail.tokenHandler).toBe('shared_token_vault');
    expect(gmail.syncRunner).toBe(CONNECTOR_PROVIDERS.gmail);
    expect(gmail.webhookHandler).toBeNull();

    const calendar = getConnectorDefinition(
      CONNECTOR_PROVIDERS.google_calendar
    );
    expect(calendar.oauthScopes).toEqual(
      expect.arrayContaining([
        GOOGLE_OAUTH_SCOPE.calendarEventsReadonly,
        GOOGLE_OAUTH_SCOPE.calendarEvents,
      ])
    );
    expect(calendar.syncRunner).toBe(CONNECTOR_PROVIDERS.google_calendar);

    const youtube = getConnectorDefinition(CONNECTOR_PROVIDERS.youtube);
    expect(youtube.syncRunner).toBe(CONNECTOR_PROVIDERS.youtube);

    const spotify = getConnectorDefinition(CONNECTOR_PROVIDERS.spotify);
    expect(spotify.tokenHandler).toBe('shared_token_vault');
    expect(spotify.oauthBundle).toBe('spotify');
    expect(spotify.oauthScopes).toEqual(
      expect.arrayContaining([
        'playlist-modify-public',
        'playlist-read-private',
        'ugc-image-upload',
      ])
    );
  });

  it('unions Google OAuth scopes for the combined authorize flow', () => {
    const scopes = getOAuthScopesForBundle('google');
    expect(scopes).toEqual([
      GOOGLE_OAUTH_SCOPE.gmailReadonly,
      GOOGLE_OAUTH_SCOPE.userinfoEmail,
      GOOGLE_OAUTH_SCOPE.calendarEventsReadonly,
      GOOGLE_OAUTH_SCOPE.calendarEvents,
    ]);
    // userinfo.email appears once even though both providers request it
    expect(
      scopes.filter(scope => scope === GOOGLE_OAUTH_SCOPE.userinfoEmail)
    ).toHaveLength(1);
  });

  it('groups Google OAuth providers', () => {
    expect(GOOGLE_CONNECTOR_PROVIDERS).toEqual([
      CONNECTOR_PROVIDERS.gmail,
      CONNECTOR_PROVIDERS.google_calendar,
    ]);
    expect(YOUTUBE_CONNECTOR_PROVIDERS).toEqual([CONNECTOR_PROVIDERS.youtube]);
  });

  it('validates provider ids', () => {
    expect(isConnectorProviderId('gmail')).toBe(true);
    expect(isConnectorProviderId('youtube')).toBe(true);
    expect(isConnectorProviderId('spotify')).toBe(true);
    expect(isConnectorProviderId('instagram')).toBe(false);
    expect(() => assertConnectorProviderId('instagram')).toThrow(
      'Unknown connector provider'
    );
  });

  it('accepts only registered providers in zod schema', () => {
    expect(
      connectorProviderSchema.safeParse(CONNECTOR_PROVIDERS.gmail).success
    ).toBe(true);
    expect(connectorProviderSchema.safeParse('instagram').success).toBe(false);
  });

  it('keeps registry keys aligned with provider ids', () => {
    for (const providerId of Object.keys(CONNECTOR_REGISTRY)) {
      expect(
        CONNECTOR_REGISTRY[providerId as keyof typeof CONNECTOR_REGISTRY].id
      ).toBe(providerId);
    }
  });
});

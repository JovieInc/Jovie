import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * Better Auth core + OAuth-provider tables (better-auth@1.7.5).
 *
 * Core tables are owned by Better Auth via its Drizzle adapter
 * (`modelName` mapping: user→ba_users, session→ba_sessions,
 * account→ba_accounts, verification→ba_verifications). They are intentionally
 * separate from the app `users` table; the link column is
 * `users.better_auth_user_id` (nullable, unique).
 *
 * OAuth-provider tables (`oauthClient` / `oauthRefreshToken` /
 * `oauthAccessToken` / `oauthConsent` / `oauthResource` /
 * `oauthClientResource` / `oauthClientAssertion`) must cover every field
 * declared by the pinned `@better-auth/oauth-provider` schema. Contract:
 * `tests/unit/auth/oauth-provider-schema-contract.test.ts`.
 *
 * Field keys are camelCase to match Better Auth's default `fieldName`s — the
 * Drizzle adapter resolves columns by TS property name — while SQL column
 * names stay snake_case per repo convention.
 */

export const baUsers = pgTable('ba_users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  phoneNumber: text('phone_number').unique(),
  phoneNumberVerified: boolean('phone_number_verified')
    .notNull()
    .default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const baSessions = pgTable(
  'ba_sessions',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => baUsers.id, { onDelete: 'cascade' }),
  },
  table => ({
    tokenIdx: uniqueIndex('idx_ba_sessions_token').on(table.token),
    userIdIdx: index('idx_ba_sessions_user_id').on(table.userId),
  })
);

/** Asymmetric signing keys used by Better Auth's JWT/OIDC issuer. */
export const baJwks = pgTable('ba_jwks', {
  id: text('id').primaryKey(),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  expiresAt: timestamp('expires_at'),
  alg: text('alg'),
  crv: text('crv'),
});

export const baOauthClients = pgTable(
  'ba_oauth_clients',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id').notNull().unique(),
    clientSecret: text('client_secret'),
    disabled: boolean('disabled').notNull().default(false),
    skipConsent: boolean('skip_consent'),
    enableEndSession: boolean('enable_end_session'),
    subjectType: text('subject_type'),
    scopes: jsonb('scopes').$type<string[]>(),
    userId: text('user_id').references(() => baUsers.id, {
      onDelete: 'cascade',
    }),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
    clientDiscoveryId: text('client_discovery_id'),
    clientCredentialsScopes: jsonb('client_credentials_scopes').$type<
      string[]
    >(),
    applicationType: text('application_type'),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: jsonb('contacts').$type<string[]>(),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: jsonb('redirect_uris').$type<string[]>().notNull(),
    postLogoutRedirectUris: jsonb('post_logout_redirect_uris').$type<
      string[]
    >(),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: boolean(
      'backchannel_logout_session_required'
    ),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    jwks: text('jwks'),
    jwksUri: text('jwks_uri'),
    grantTypes: jsonb('grant_types').$type<string[]>(),
    responseTypes: jsonb('response_types').$type<string[]>(),
    public: boolean('public'),
    type: text('type'),
    requirePKCE: boolean('require_pkce'),
    dpopBoundAccessTokens: boolean('dpop_bound_access_tokens').default(false),
    referenceId: text('reference_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
  },
  table => ({
    userIdIdx: index('idx_ba_oauth_clients_user_id').on(table.userId),
  })
);

export const baOauthRefreshTokens = pgTable(
  'ba_oauth_refresh_tokens',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => baOauthClients.clientId, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => baSessions.id, {
      onDelete: 'set null',
    }),
    userId: text('user_id')
      .notNull()
      .references(() => baUsers.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: jsonb('resources').$type<string[]>(),
    requestedUserInfoClaims: jsonb('requested_user_info_claims').$type<
      string[]
    >(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    revoked: timestamp('revoked'),
    rotatedAt: timestamp('rotated_at'),
    rotationReplayResponse: text('rotation_replay_response'),
    rotationReplayExpiresAt: timestamp('rotation_replay_expires_at'),
    authTime: timestamp('auth_time'),
    confirmation: jsonb('confirmation').$type<Record<string, unknown>>(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
  },
  table => ({
    clientIdIdx: index('idx_ba_oauth_refresh_tokens_client_id').on(
      table.clientId
    ),
    sessionIdIdx: index('idx_ba_oauth_refresh_tokens_session_id').on(
      table.sessionId
    ),
    userIdIdx: index('idx_ba_oauth_refresh_tokens_user_id').on(table.userId),
    authorizationCodeIdIdx: index(
      'idx_ba_oauth_refresh_tokens_authorization_code_id'
    ).on(table.authorizationCodeId),
  })
);

export const baOauthAccessTokens = pgTable(
  'ba_oauth_access_tokens',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => baOauthClients.clientId, { onDelete: 'cascade' }),
    sessionId: text('session_id').references(() => baSessions.id, {
      onDelete: 'set null',
    }),
    userId: text('user_id').references(() => baUsers.id, {
      onDelete: 'cascade',
    }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: jsonb('resources').$type<string[]>(),
    requestedUserInfoClaims: jsonb('requested_user_info_claims').$type<
      string[]
    >(),
    refreshId: text('refresh_id').references(() => baOauthRefreshTokens.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    revoked: timestamp('revoked'),
    confirmation: jsonb('confirmation').$type<Record<string, unknown>>(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
  },
  table => ({
    clientIdIdx: index('idx_ba_oauth_access_tokens_client_id').on(
      table.clientId
    ),
    sessionIdIdx: index('idx_ba_oauth_access_tokens_session_id').on(
      table.sessionId
    ),
    userIdIdx: index('idx_ba_oauth_access_tokens_user_id').on(table.userId),
    refreshIdIdx: index('idx_ba_oauth_access_tokens_refresh_id').on(
      table.refreshId
    ),
    authorizationCodeIdIdx: index(
      'idx_ba_oauth_access_tokens_authorization_code_id'
    ).on(table.authorizationCodeId),
  })
);

export const baOauthConsents = pgTable(
  'ba_oauth_consents',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => baOauthClients.clientId, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => baUsers.id, {
      onDelete: 'cascade',
    }),
    referenceId: text('reference_id'),
    resources: jsonb('resources').$type<string[]>(),
    requestedUserInfoClaims: jsonb('requested_user_info_claims').$type<
      string[]
    >(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => ({
    clientIdIdx: index('idx_ba_oauth_consents_client_id').on(table.clientId),
    userIdIdx: index('idx_ba_oauth_consents_user_id').on(table.userId),
  })
);

/** Protected resources registered with the OAuth provider. */
export const baOauthResources = pgTable('ba_oauth_resources', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull().unique(),
  name: text('name').notNull(),
  accessTokenTtl: integer('access_token_ttl'),
  refreshTokenTtl: integer('refresh_token_ttl'),
  signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'),
  allowedScopes: jsonb('allowed_scopes').$type<string[]>(),
  customClaims: jsonb('custom_claims').$type<Record<string, unknown>>(),
  dpopBoundAccessTokensRequired: boolean(
    'dpop_bound_access_tokens_required'
  ).default(false),
  disabled: boolean('disabled').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  policyVersion: integer('policy_version').default(1),
  metadata: jsonb('metadata').$type<Record<string, unknown>>(),
});

/** Many-to-many grant of OAuth clients to protected resources. */
export const baOauthClientResources = pgTable(
  'ba_oauth_client_resources',
  {
    id: text('id').primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => baOauthClients.clientId, { onDelete: 'cascade' }),
    resourceId: text('resource_id')
      .notNull()
      .references(() => baOauthResources.identifier, {
        onDelete: 'cascade',
      }),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => ({
    clientIdIdx: index('idx_ba_oauth_client_resources_client_id').on(
      table.clientId
    ),
    resourceIdIdx: index('idx_ba_oauth_client_resources_resource_id').on(
      table.resourceId
    ),
  })
);

/** Expiring client assertions (private_key_jwt / CIMD proofs). */
export const baOauthClientAssertions = pgTable('ba_oauth_client_assertions', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const baAccounts = pgTable(
  'ba_accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => baUsers.id, { onDelete: 'cascade' }),
    // access/refresh: account.encryptOAuthTokens. id_token: account write
    // hook (Better Auth 1.7.25 setTokenUtil does not cover idToken).
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => ({
    userIdIdx: index('idx_ba_accounts_user_id').on(table.userId),
  })
);

export const baVerifications = pgTable(
  'ba_verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  table => ({
    identifierIdx: index('idx_ba_verifications_identifier').on(
      table.identifier
    ),
  })
);

/**
 * WebAuthn passkeys (`@better-auth/passkey@1.7.5`). A passkey authentication
 * is the admin step-up factor for Ovie (JOV-4806); see `lib/admin/mfa.ts`.
 */
export const baPasskeys = pgTable(
  'ba_passkeys',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    publicKey: text('public_key').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => baUsers.id, { onDelete: 'cascade' }),
    credentialID: text('credential_id').notNull(),
    counter: integer('counter').notNull(),
    deviceType: text('device_type').notNull(),
    backedUp: boolean('backed_up').notNull(),
    transports: text('transports'),
    createdAt: timestamp('created_at').defaultNow(),
    aaguid: text('aaguid'),
  },
  table => ({
    userIdIdx: index('idx_ba_passkeys_user_id').on(table.userId),
    credentialIdIdx: uniqueIndex('idx_ba_passkeys_credential_id').on(
      table.credentialID
    ),
  })
);

// Types
export type BaUser = typeof baUsers.$inferSelect;
export type NewBaUser = typeof baUsers.$inferInsert;

export type BaSession = typeof baSessions.$inferSelect;
export type NewBaSession = typeof baSessions.$inferInsert;

export type BaAccount = typeof baAccounts.$inferSelect;
export type NewBaAccount = typeof baAccounts.$inferInsert;

export type BaVerification = typeof baVerifications.$inferSelect;
export type NewBaVerification = typeof baVerifications.$inferInsert;

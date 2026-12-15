/**
 * Allowlist for `ba_*` columns whose names look like secrets.
 * The guard test fails when the schema adds a match that is not listed.
 *
 * `public-identifier` means the column is not a stored secret: a public
 * key, an id, a method name, a boolean flag, a TTL, or an expiry.
 * Evidence for hashed/encrypted entries is in the guard test comments
 * and in better-auth.ts (`encryptOAuthTokens`, `storeTokens`,
 * `storeClientSecret`, JWT private-key encryption).
 */
export type BaSecretProtection = 'encrypted' | 'hashed' | 'public-identifier';

export const BA_SECRET_COLUMN_ALLOWLIST: Record<string, BaSecretProtection> = {
  'ba_jwks.public_key': 'public-identifier',
  'ba_jwks.private_key': 'encrypted',
  'ba_oauth_clients.client_secret': 'hashed',
  'ba_oauth_clients.token_endpoint_auth_method': 'public-identifier',
  'ba_oauth_clients.dpop_bound_access_tokens': 'public-identifier',
  'ba_oauth_refresh_tokens.token': 'hashed',
  'ba_oauth_refresh_tokens.authorization_code_id': 'public-identifier',
  'ba_oauth_access_tokens.token': 'hashed',
  'ba_oauth_access_tokens.authorization_code_id': 'public-identifier',
  'ba_oauth_resources.access_token_ttl': 'public-identifier',
  'ba_oauth_resources.refresh_token_ttl': 'public-identifier',
  'ba_oauth_resources.signing_key_id': 'public-identifier',
  'ba_oauth_resources.dpop_bound_access_tokens_required': 'public-identifier',
  'ba_accounts.access_token': 'encrypted',
  'ba_accounts.refresh_token': 'encrypted',
  'ba_accounts.id_token': 'encrypted',
  'ba_accounts.access_token_expires_at': 'public-identifier',
  'ba_accounts.refresh_token_expires_at': 'public-identifier',
  'ba_accounts.password': 'hashed',
  'ba_passkeys.public_key': 'public-identifier',
};

/**
 * Better Auth stores the session cookie value in `ba_sessions.token` and
 * looks sessions up by that exact string. It is the only reviewed
 * plaintext exception. Do not add another.
 */
export const BA_PLAINTEXT_LOOKUP_EXCEPTIONS = ['ba_sessions.token'] as const;

const SECRET_COLUMN_NAME = /(token|secret|otp|password|code|key)/i;
const COLUMN_DEF =
  /(\w+)\s*:\s*(?:text|boolean|integer|jsonb|timestamp|numeric|bigint)\(\s*'([^']+)'/g;

export interface BaSecretColumnHit {
  table: string;
  property: string;
  column: string;
  key: string;
}

export function scanBaSecretColumns(source: string): BaSecretColumnHit[] {
  const tables = [...source.matchAll(/pgTable\(\s*'([^']+)'/g)].map(match => ({
    name: match[1] ?? '',
    index: match.index ?? 0,
  }));
  const hits: BaSecretColumnHit[] = [];
  for (const match of source.matchAll(COLUMN_DEF)) {
    const index = match.index ?? 0;
    const table = [...tables].reverse().find(entry => entry.index < index);
    if (!table?.name.startsWith('ba_')) continue;
    const property = match[1] ?? '';
    const column = match[2] ?? '';
    if (
      !SECRET_COLUMN_NAME.test(property) &&
      !SECRET_COLUMN_NAME.test(column)
    ) {
      continue;
    }
    hits.push({
      table: table.name,
      property,
      column,
      key: `${table.name}.${column}`,
    });
  }
  return hits;
}

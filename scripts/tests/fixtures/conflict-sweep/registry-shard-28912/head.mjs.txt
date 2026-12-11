// Authentication sessions and routing data emit no markup.
export const AUTH_DATA_FILES = [
  'apps/web/lib/auth/agent-api-key.ts',
  'apps/web/lib/auth/api-key-plugin.ts',
  // JOV-16861: byte-level native session exchange and routing state.
  // The rendered Safari handback has its own exact visual capture route.
  'apps/web/app/api/auth/native/exchange/route.ts',
  'apps/web/lib/auth/routing-state.server.ts',
  'apps/web/lib/auth/better-auth.ts',
  'apps/web/lib/auth/profile-access.ts',
  'apps/web/lib/auth/rate-limit-rules.ts',
  // Better Auth secrets at rest: cipher helpers, the column allowlist and the
  // ba_* table definitions. Server data only; no component renders them.
  'apps/web/lib/auth/ba-token-encryption.ts',
  'apps/web/lib/auth/ba-secret-columns.ts',
  'apps/web/lib/db/schema/better-auth.ts',
];

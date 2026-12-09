// Authentication sessions and routing data emit no markup.
export const AUTH_DATA_FILES = [
  'apps/web/lib/auth/agent-api-key.ts',
  'apps/web/lib/auth/api-key-plugin.ts',
  // JOV-16861: byte-level native session exchange and routing state.
  // The rendered Safari handback has its own exact visual capture route.
  'apps/web/app/api/auth/native/exchange/route.ts',
  // JOV-14474: email sync returns JSON only; outcome check is integration + unit.
  'apps/web/app/api/account/email/route.ts',
  'apps/web/lib/auth/routing-state.server.ts',
  'apps/web/lib/auth/better-auth.ts',
  'apps/web/lib/auth/profile-access.ts',
  'apps/web/lib/auth/rate-limit-rules.ts',
];

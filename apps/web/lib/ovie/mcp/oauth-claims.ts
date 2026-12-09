export type CodeClaims = {
  readonly t: 'a';
  readonly jti: string;
  readonly c: string;
  readonly r: string;
  readonly ch: string;
  readonly sub: string;
  readonly email?: string;
  readonly admin: boolean;
  readonly scopes: string[];
  readonly exp: number;
};
export type RefreshClaims = {
  readonly t: 'r';
  readonly family: string;
  readonly authority: 'user' | 'machine';
  readonly c: string;
  readonly sub: string;
  readonly email?: string;
  readonly admin: boolean;
  readonly scopes: string[];
  readonly exp: number;
  readonly jti: string;
};

function hasStringScopes(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every(scope => typeof scope === 'string')
  );
}

export function isCodeClaims(value: CodeClaims | null): value is CodeClaims {
  return Boolean(
    value &&
      value.t === 'a' &&
      typeof value.jti === 'string' &&
      value.jti &&
      typeof value.c === 'string' &&
      typeof value.r === 'string' &&
      typeof value.ch === 'string' &&
      typeof value.sub === 'string' &&
      typeof value.admin === 'boolean' &&
      hasStringScopes(value.scopes) &&
      typeof value.exp === 'number' &&
      Number.isFinite(value.exp)
  );
}

export function isRefreshClaims(
  value: RefreshClaims | null
): value is RefreshClaims {
  return Boolean(
    value &&
      value.t === 'r' &&
      typeof value.family === 'string' &&
      value.family &&
      (value.authority === 'user' || value.authority === 'machine') &&
      typeof value.c === 'string' &&
      typeof value.sub === 'string' &&
      typeof value.admin === 'boolean' &&
      hasStringScopes(value.scopes) &&
      typeof value.exp === 'number' &&
      Number.isFinite(value.exp) &&
      typeof value.jti === 'string' &&
      value.jti
  );
}

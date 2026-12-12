import type { AuthClient, NativeAuthClient } from './index';

export const NATIVE_HANDBACK_BOUNCE_PATHS = {
  ios: '/auth/ios/complete',
  macos: '/auth/macos/complete',
  electron: '/auth/native-return',
} as const satisfies Record<NativeAuthClient, string>;

const IOS_AUTH_COMPLETE_URL = 'ie.jov.jovie://auth/complete';
export const IOS_AUTH_COMPLETE_SCHEME = 'ie.jov.jovie';
export const MACOS_AUTH_COMPLETE_SCHEME = 'ie.jov.jovie.mac';
const MACOS_AUTH_COMPLETE_URL = `${MACOS_AUTH_COMPLETE_SCHEME}://auth/complete`;
const IOS_UNIVERSAL_AUTH_COMPLETE_PATH = NATIVE_HANDBACK_BOUNCE_PATHS.ios;

/** Swift auth confirms the originating browser attempt. Legacy iOS may omit it. */
export function isValidNativeAttempt(
  client: unknown,
  value: unknown
): value is string | undefined {
  return (
    (value === undefined && client !== 'macos') ||
    ((client === 'ios' || client === 'macos') &&
      typeof value === 'string' &&
      value.length === 43 &&
      /^[A-Za-z0-9_-]{43}$/.test(value))
  );
}

export function requireNativeAttempt(client: AuthClient, value: unknown): void {
  if (!isValidNativeAttempt(client, value))
    throw new Error('Invalid native_attempt');
}

export function buildUrlWithCodeAndState(
  baseUrl: string,
  input: {
    readonly code: string;
    readonly state: string;
    readonly desktopFlow?: string | null;
    readonly nativeAttempt?: string;
  },
  client: NativeAuthClient = 'ios'
): string {
  requireNativeAttempt(client, input.nativeAttempt);
  const url = new URL(baseUrl);
  if (input.nativeAttempt !== undefined) {
    url.searchParams.set('native_attempt', input.nativeAttempt);
  }
  url.searchParams.set('code', input.code);
  url.searchParams.set('state', input.state);
  if (input.desktopFlow) {
    url.searchParams.set('desktop_flow', input.desktopFlow);
  }
  return url.toString();
}

export function buildIosAuthCompleteUrl(input: {
  readonly nativeAttempt?: string;
  readonly code: string;
  readonly state: string;
}): string {
  return buildUrlWithCodeAndState(IOS_AUTH_COMPLETE_URL, input);
}

export function buildMacosAuthCompleteUrl(input: {
  readonly nativeAttempt?: string;
  readonly code: string;
  readonly state: string;
}): string {
  return buildUrlWithCodeAndState(MACOS_AUTH_COMPLETE_URL, input, 'macos');
}

export function buildIosUniversalAuthCompleteUrl(input: {
  readonly nativeAttempt?: string;
  readonly origin: string;
  readonly code: string;
  readonly state: string;
}): string {
  return buildUrlWithCodeAndState(
    new URL(IOS_UNIVERSAL_AUTH_COMPLETE_PATH, input.origin).toString(),
    input
  );
}

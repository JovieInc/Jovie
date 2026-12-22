import {
  displayValue,
  JovieInputError,
  JovieRequestError,
  JovieTimeoutError,
  normalizeBaseUrl,
  type ResourceOptions,
  requestJson,
} from './client.js';

/*
 * Mirrors apps/web/lib/smart-link-mvp/contract.ts (JOV-16518). The CLI ships
 * on its own, so it copies the wire contract instead of importing it. Keep the
 * two in step: same query bound, kinds, error codes and result fields.
 * link-contract-drift.test.ts fails the CLI lane the moment they disagree.
 */
export const LINK_QUERY_MAX = 300;
export const LINK_KINDS = ['track', 'artist'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const LINK_ERROR_CODES = [
  'RATE_LIMITED',
  'UNSUPPORTED_INPUT',
  'NOT_FOUND',
  'FEATURE_DISABLED',
  'BUDGET_EXHAUSTED',
  'LIMIT_REACHED',
  'UPSTREAM_FAILURE',
] as const;
export type LinkErrorCode = (typeof LINK_ERROR_CODES)[number];

export interface LinkProvider {
  readonly key: string;
  readonly label: string;
  readonly url: string;
}

export interface LinkCandidate {
  readonly id: string;
  readonly name: string;
  readonly artist: string | null;
  readonly url: string | null;
  readonly artworkUrl: string | null;
}

export const LINK_STATUSES = [
  'created',
  'existing',
  'needs_choice',
  'not_found',
  'error',
] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

/**
 * `code` is the short-link code on created/existing results and a machine
 * error code on error results.
 */
export interface LinkResult {
  readonly status: LinkStatus;
  readonly code?: string;
  readonly shortUrl?: string | null;
  readonly pageUrl?: string | null;
  readonly title?: string | null;
  readonly artist?: string | null;
  readonly artworkUrl?: string | null;
  readonly providers?: readonly LinkProvider[];
  readonly candidates?: readonly LinkCandidate[];
  readonly claimUrl?: string | null;
  readonly claimed?: boolean;
  readonly plansUrl?: string;
}

/** Exit status when the input matched several releases and nothing was made. */
export const LINK_NEEDS_CHOICE_EXIT = 3;

/** Stable, distinct exit status per server error code. Never renumber. */
export const LINK_EXIT_CODES: Readonly<Record<LinkErrorCode, number>> = {
  RATE_LIMITED: 10,
  UNSUPPORTED_INPUT: 11,
  NOT_FOUND: 12,
  FEATURE_DISABLED: 13,
  BUDGET_EXHAUSTED: 14,
  LIMIT_REACHED: 15,
  UPSTREAM_FAILURE: 16,
};

/**
 * Exit status when Jovie gave no answer before the client deadline
 * (`JOVIE_TIMEOUT_MS`). Client-side, so it is not a server error code.
 */
export const LINK_TIMEOUT_EXIT = 17;

/** `--help` exit-code and example lines; ends on the Examples header. */
export const LINK_HELP = `Link exit codes:
  3 Choose a candidate URL
  10 RATE_LIMITED, 11 UNSUPPORTED_INPUT, 12 NOT_FOUND, 13 FEATURE_DISABLED
  14 BUDGET_EXHAUSTED, 15 LIMIT_REACHED, 16 UPSTREAM_FAILURE, 17 TIMEOUT

Examples:
  jovie link https://open.spotify.com/track/<id>
  jovie link USRC17607839 --json
  jovie link "Rick Astley - Never Gonna Give You Up"`;

/** `jovie link <query>` is the short form of `jovie link create <query>`. */
export function linkAlias(positionals: readonly string[]): readonly string[] {
  return positionals[0] === 'link' && positionals[1] !== 'create'
    ? ['link', 'create', ...positionals.slice(1)]
    : positionals;
}

/**
 * A CLI rendering with its own exit status (a link that needs a choice exits
 * 3). MCP callers get the plain result instead.
 */
export class CliOutcome {
  constructor(
    readonly stdout: string,
    readonly exitCode: number,
    readonly stderr = ''
  ) {}

  /** Writes each non-empty stream as whole lines; returns the exit status. */
  write(
    out: { write(chunk: string): unknown },
    err: { write(chunk: string): unknown }
  ): number {
    for (const [stream, text] of [
      [out, this.stdout],
      [err, this.stderr],
    ] as const) {
      if (text) stream.write(text.endsWith('\n') ? text : `${text}\n`);
    }
    return this.exitCode;
  }
}

const RETRYABLE: ReadonlySet<LinkErrorCode> = new Set([
  'RATE_LIMITED',
  'BUDGET_EXHAUSTED',
  'LIMIT_REACHED',
  'UPSTREAM_FAILURE',
]);

export class LinkRequestError extends JovieRequestError {
  readonly exitCode: number;

  constructor(
    readonly linkCode: LinkErrorCode,
    url: string,
    status?: number,
    responseBody?: string,
    retryAfterSeconds?: number
  ) {
    super(
      linkErrorMessage(linkCode, retryAfterSeconds),
      url,
      status,
      responseBody,
      retryAfterSeconds,
      linkCode,
      RETRYABLE.has(linkCode)
    );
    this.name = 'LinkRequestError';
    this.exitCode = LINK_EXIT_CODES[linkCode];
  }
}

/** No answer before the client deadline; the server may still have made the link. */
export class LinkTimeoutError extends JovieTimeoutError {
  readonly exitCode = LINK_TIMEOUT_EXIT;

  constructor(cause: JovieTimeoutError) {
    super(
      `${cause.message.replace(/ Check your connection and try again\.$/, '')} Rerun the same command to get the link.`,
      cause.url,
      cause.status,
      true
    );
    this.name = 'LinkTimeoutError';
    this.cause = cause;
  }
}

/** The documented `link` exit status for an error, if it has one. */
export function linkExitCode(error: unknown): number | undefined {
  return error instanceof LinkRequestError || error instanceof LinkTimeoutError
    ? error.exitCode
    : undefined;
}

function isLinkErrorCode(value: unknown): value is LinkErrorCode {
  return (
    typeof value === 'string' &&
    (LINK_ERROR_CODES as readonly string[]).includes(value)
  );
}

/** Retry-After in words; long waits (monthly limits) read in days. */
export function retryWhen(
  seconds: number | undefined,
  fallback: string
): string {
  if (seconds === undefined) return fallback;
  if (seconds <= 1) return 'Retry now.';
  if (seconds < 90) return `Retry in ${seconds}s.`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 90) return `Retry in ${minutes} minutes.`;
  const hours = Math.ceil(seconds / 3_600);
  if (hours < 36) return `Retry in ${hours} hours.`;
  return `Retry in ${Math.ceil(seconds / 86_400)} days.`;
}

export function linkErrorMessage(
  code: LinkErrorCode,
  retryAfterSeconds?: number
): string {
  switch (code) {
    case 'RATE_LIMITED':
      return `Too many link requests. ${retryWhen(retryAfterSeconds, 'Retry in a minute.')}`;
    case 'UNSUPPORTED_INPUT':
      return 'Jovie cannot make a link from that input. Pass an ISRC, a UPC, or a Spotify, Apple Music, or Deezer track, album, or artist URL.';
    case 'NOT_FOUND':
      return 'No release matches that input. Check the ISRC, UPC, or URL.';
    case 'FEATURE_DISABLED':
      return 'Link creation is disabled. Check `--base-url`.';
    case 'BUDGET_EXHAUSTED':
      return `Link creation is paused. ${retryWhen(retryAfterSeconds, 'Try again later.')}`;
    case 'LIMIT_REACHED':
      return `This connection has used this month's free links. ${retryWhen(retryAfterSeconds, 'Retry next month (UTC).')}`;
    case 'UPSTREAM_FAILURE':
      return `A music catalog did not answer. ${retryWhen(retryAfterSeconds, 'Retry in a minute.')}`;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function httpUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function invalidResponse(url: string): JovieRequestError {
  return new JovieRequestError(
    `POST ${url} returned an unexpected link response. Check --base-url.`,
    url,
    undefined,
    undefined,
    undefined,
    'INVALID_RESPONSE',
    false
  );
}

/** A created/existing result with usable links, or candidates to choose from. */
function isUsableResult(
  body: Record<string, unknown>
): body is Record<string, unknown> & LinkResult {
  switch (body.status) {
    case 'created':
    case 'existing':
      return (
        httpUrl(body.shortUrl) &&
        (body.claimUrl == null || httpUrl(body.claimUrl))
      );
    case 'needs_choice':
      return (
        Array.isArray(body.candidates) &&
        body.candidates.every(
          candidate => isObject(candidate) && typeof candidate.name === 'string'
        )
      );
    default:
      return false;
  }
}

/** Accept only results this client can act on; anything else is one clear line. */
function checkedResult(body: unknown, url: string): LinkResult {
  if (!isObject(body)) throw invalidResponse(url);
  if (isUsableResult(body)) return body;
  if (body.status === 'not_found' || body.status === 'error') {
    const code = body.code ?? (body.status === 'not_found' ? 'NOT_FOUND' : '');
    if (!isLinkErrorCode(code)) throw invalidResponse(url);
    throw new LinkRequestError(code, url, 200);
  }
  throw invalidResponse(url);
}

/**
 * Make (or reuse) one public Jovie link from an ISRC, UPC, or music URL.
 * Anonymous: no account, key or login. A write, so it is never retried.
 */
export async function createLink(
  query: string,
  flags: { readonly kind?: string } = {},
  options: ResourceOptions = {}
): Promise<LinkResult> {
  const value = query.trim();
  if (!value || value.length > LINK_QUERY_MAX) {
    throw new JovieInputError(
      `Provide an ISRC, a UPC, a music URL, or a song or artist name of 1-${LINK_QUERY_MAX} characters.`
    );
  }
  const { kind } = flags;
  if (kind !== undefined && !(LINK_KINDS as readonly string[]).includes(kind)) {
    throw new JovieInputError(
      'Invalid link kind. Use `--kind track` or `--kind artist`.'
    );
  }
  const url = `${normalizeBaseUrl(options.baseUrl)}/api/links`;
  let body: unknown;
  try {
    body = await requestJson('/api/links', options, {
      query: value,
      ...(kind === undefined ? {} : { kind }),
    });
  } catch (error) {
    if (error instanceof JovieTimeoutError) throw new LinkTimeoutError(error);
    if (error instanceof JovieRequestError && isLinkErrorCode(error.apiCode)) {
      throw new LinkRequestError(
        error.apiCode,
        error.url,
        error.status,
        error.responseBody,
        error.retryAfterSeconds
      );
    }
    throw error;
  }
  return checkedResult(body, url);
}

function safeUrl(value: string): string {
  return displayValue(new URL(value).href, 2_048);
}

/** CLI text: the short link alone on line one, the claim link on line two. */
export function formatLinkResult(result: LinkResult): {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
} {
  if (result.status === 'needs_choice') {
    const candidates = result.candidates ?? [];
    const list = candidates.map((candidate, index) =>
      [
        `${index + 1}. ${displayValue(candidate.name)}`,
        ...(candidate.artist ? [displayValue(candidate.artist)] : []),
        httpUrl(candidate.url) ? safeUrl(candidate.url as string) : 'no URL',
      ].join(' - ')
    );
    return {
      stdout: list.join('\n'),
      stderr: candidates.length
        ? 'Several releases match. Run `jovie link <url>` with a candidate URL.'
        : 'No release matches. Pass a track URL, ISRC, or UPC.',
      exitCode: LINK_NEEDS_CHOICE_EXIT,
    };
  }
  return {
    stdout: [result.shortUrl, result.claimUrl]
      .filter((value): value is string => httpUrl(value))
      .map(safeUrl)
      .join('\n'),
    stderr: '',
    exitCode: 0,
  };
}

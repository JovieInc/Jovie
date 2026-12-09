/** Argument/flag misuse: exit 2 and a one-line hint. */
export class UsageError extends Error {
  readonly code = 'USAGE_ERROR' as const;
}

import { HELP_HINT, withFix } from './writing-contract.js';

/** Argument/flag misuse: exit 2 and a one-line hint. */
export class UsageError extends Error {
  readonly code = 'USAGE_ERROR' as const;

  constructor(problem: string, fix = HELP_HINT) {
    super(withFix(problem, fix));
  }
}

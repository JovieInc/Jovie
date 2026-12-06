import 'server-only';

export class TeleprompterTakeError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    options?: { cause?: unknown }
  ) {
    super(code, options);
    this.name = 'TeleprompterTakeError';
  }
}

import {
  DEFAULT_TIMEOUT_MS,
  JovieInputError,
  JovieRequestError,
  type ResourceOptions,
} from './client.js';
import { UsageError } from './usage-error.js';

/** `JOVIE_TIMEOUT_MS` bounds every request (1s-120s); CI shortens it. */
export function timeoutFromEnv(
  value = process.env.JOVIE_TIMEOUT_MS
): number | undefined {
  if (value === undefined || value === '') return undefined;
  const ms = Number(value);
  if (!Number.isInteger(ms) || ms < 1_000 || ms > 120_000) {
    throw new UsageError(
      'Invalid JOVIE_TIMEOUT_MS',
      'Set it to a whole number from 1000 to 120000'
    );
  }
  return ms;
}

export function lookupInput(input: string) {
  const value = input.trim();
  if (!/^isrc:/i.test(value)) return value;
  const code = value.slice(5).trim();
  if (!/^[a-z]{2}(?:[a-z0-9]{3}\d{7}|-[a-z0-9]{3}-\d{2}-\d{5})$/i.test(code))
    throw new JovieInputError('Invalid ISRC. Use isrc:USRC17607839.');
  return code.replaceAll('-', '').toUpperCase();
}

export class LookupTimeout extends JovieRequestError {}

// Keep a referenced clock across retries and body reads, even if a transport
// ignores abort or has no active sockets left to keep the process alive.
export async function lookupDeadline<T>(
  family: string,
  options: ResourceOptions,
  run: () => Promise<T>
) {
  if (family !== 'music' && family !== 'link') return run();
  const ms = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new LookupTimeout(
            'Jovie did not respond within ' +
              ms / 1000 +
              's.' +
              (family === 'link' ? ' The link may already exist.' : ''),
            options.baseUrl ?? '',
            undefined,
            undefined,
            undefined,
            'TIMEOUT',
            family === 'music'
          )
        ),
      ms
    );
  });
  try {
    return await Promise.race([deadline, run()]);
  } finally {
    clearTimeout(timer);
  }
}

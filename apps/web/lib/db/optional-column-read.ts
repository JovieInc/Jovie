import { unwrapPgError } from './errors';

/** Retry once, and only for an optional column on the expected relation.
 * Match the server diagnostic, never Drizzle's outer SQL (which lists every field).
 */
export async function readWithOptionalColumns<T>(
  table: string,
  columns: readonly string[],
  read: () => Promise<T>,
  fallback: () => Promise<T>
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    const { code, message } = unwrapPgError(error);
    if (code !== '42703') throw error;
    const match = /^column (?:(?:"?(\w+)"?)\.)?"?(\w+)"? does not exist$/.exec(
      message
    );
    if (
      !match ||
      (match[1] && match[1] !== table) ||
      !columns.includes(match[2])
    ) {
      throw error;
    }
    return fallback();
  }
}

import { parse } from 'csv-parse/sync';

/**
 * Reading side of `./csv`: turns an uploaded CSV into a header and rows with
 * hard size limits. Errors name the problem only and never echo file contents,
 * because these files can hold other people's contact details.
 */
export class CsvImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvImportError';
  }
}

export interface CsvImportLimits {
  readonly maxBytes: number;
  readonly maxRows: number;
}

export function readImportCsv(
  text: string,
  { maxBytes, maxRows }: CsvImportLimits
): { readonly header: readonly string[]; readonly rows: readonly string[][] } {
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new CsvImportError(
      `File is larger than ${Math.floor(maxBytes / (1024 * 1024))} MB`
    );
  }
  let records: string[][];
  try {
    records = parse(text, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      max_record_size: 64 * 1024,
      to: maxRows + 2,
    }) as string[][];
  } catch {
    throw new CsvImportError('File is not a readable CSV');
  }
  const [header, ...rows] = records;
  if (!header) throw new CsvImportError('File has no header row');
  if (rows.length > maxRows) {
    throw new CsvImportError(
      `File has more than ${maxRows} rows. Split it and import each part.`
    );
  }
  return { header, rows };
}

export function normalizeCsvHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Strips control characters and collapses whitespace; empty becomes null. */
export function cleanCsvCell(
  value: string | undefined,
  max = 300
): string | null {
  if (value == null) return null;
  const text = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, max) : null;
}

/** First alias wins, so list the most specific header names first. */
export function mapCsvHeaders<TField extends string>(
  header: readonly string[],
  aliases: Readonly<Record<TField, readonly string[]>>
): Partial<Record<TField, number>> {
  const normalized = header.map(normalizeCsvHeader);
  const mapping: Partial<Record<TField, number>> = {};
  for (const field of Object.keys(aliases) as TField[]) {
    const position = aliases[field]
      .map(alias => normalized.indexOf(alias))
      .find(index => index >= 0);
    if (position !== undefined) mapping[field] = position;
  }
  return mapping;
}

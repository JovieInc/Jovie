export interface PageDocument {
  readonly documentToken: string;
  readonly pageUrl: string;
}

export interface FieldMutationResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly appliedCount: number;
  readonly skippedCount: number;
  readonly fields: readonly {
    readonly selector: string;
    readonly status: 'written' | 'skipped' | 'failed';
  }[];
  readonly undoToken?: string;
}

export function normalizePageUrl(
  input: string | null | undefined
): string | null {
  if (!input) return null;

  try {
    const url = new URL(input);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

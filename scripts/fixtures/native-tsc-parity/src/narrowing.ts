export function first(values: readonly string[]): string {
  return values[0].toUpperCase();
}

export function implicit(value) {
  return value;
}

type Status = 'draft' | 'live';
export function label(status: Status): string {
  switch (status) {
    case 'draft':
      return 'Draft';
    case 'archived':
      return 'Archived';
  }
}

export interface Options {
  readonly mode?: 'fast';
}
export const options: Options = { mode: undefined };

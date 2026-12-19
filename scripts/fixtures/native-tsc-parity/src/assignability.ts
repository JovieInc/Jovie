export const count: number = 'one';

export function double(value: number): number {
  return value * 2;
}
double('two');

interface Release {
  readonly title: string;
  readonly isrc: string;
}
export const release: Release = { title: 'Fixture' };

export const missing = release.upc;

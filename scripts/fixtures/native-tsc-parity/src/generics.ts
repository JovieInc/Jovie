import { nothing } from './does-not-exist';

export function pick<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items];
}
pick([{ id: 1 }]);

export interface CardProps {
  readonly title: string;
}
export function card(props: CardProps): string {
  return props.title;
}
card({ title: 'x', heading: 'y' });
export const used = nothing;

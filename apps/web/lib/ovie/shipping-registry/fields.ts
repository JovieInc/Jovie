/** Shared Shipping field helpers. Missing measurements stay unknown, never zero. */

export type FieldState = 'measured' | 'stale' | 'unknown';

export type ShippingField = {
  readonly id: string;
  readonly label: string;
  readonly value: string | null;
  readonly state: FieldState;
  readonly source: string;
  readonly sourceAt: string | null;
  readonly window: string | null;
  readonly reason: string | null;
};

export type ShippingSection = {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly sourceAt: string | null;
  readonly state: FieldState;
  readonly fields: readonly ShippingField[];
};

export type ShippingRegistryView = {
  readonly schema: 'jovie.shipping-registry/v1';
  readonly fetchedAt: string;
  readonly registryPath: string;
  readonly registryEmittedAt: string | null;
  readonly sections: readonly ShippingSection[];
};

export type Json = Record<string, unknown>;

export function record(value: unknown): Json | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : null;
}

export function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

export function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function isoFromEpoch(value: unknown): string | null {
  const n = finite(value);
  if (n === null) return null;
  const ms = n > 1e12 ? n : n * 1000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function ageMs(sourceAt: string | null, nowMs: number): number | null {
  if (!sourceAt) return null;
  const ms = Date.parse(sourceAt);
  return Number.isFinite(ms) ? Math.max(0, nowMs - ms) : null;
}

function stateFor(
  value: string | null,
  sourceAt: string | null,
  nowMs: number,
  staleAfterMs: number
): FieldState {
  if (value === null) return 'unknown';
  const age = ageMs(sourceAt, nowMs);
  if (age === null || age > staleAfterMs) return 'stale';
  return 'measured';
}

export function field(
  partial: Omit<ShippingField, 'state'> & {
    staleAfterMs: number;
    forceStale?: boolean;
  },
  nowMs: number
): ShippingField {
  const { staleAfterMs, forceStale, ...rest } = partial;
  const state = stateFor(rest.value, rest.sourceAt, nowMs, staleAfterMs);
  return {
    ...rest,
    state: forceStale && state === 'measured' ? 'stale' : state,
  };
}

export function sectionState(fields: readonly ShippingField[]): FieldState {
  if (fields.some(item => item.state === 'unknown')) return 'unknown';
  if (fields.some(item => item.state === 'stale')) return 'stale';
  return 'measured';
}

export function countText(value: unknown): string | null {
  const n = finite(value);
  return n === null ? null : String(n);
}

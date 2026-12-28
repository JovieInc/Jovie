import 'server-only';

import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { ovieOperatingKv } from '@/lib/db/schema/ovie';
import { captureWarning } from '@/lib/error-tracking';

/**
 * A KV row is read whole on every access. One MB-sized row read per request was
 * 507 GB of Neon egress in October 2026. Rows over this budget must be split
 * (hot state + append-only chunks); the warning makes growth visible before it
 * costs money. Warn-only so a write never fails on size.
 */
export const OVIE_OPERATING_KV_ROW_BUDGET_BYTES = 256 * 1024;

function warnIfOverBudget(key: string, value: unknown): void {
  const bytes =
    typeof value === 'string'
      ? value.length
      : (JSON.stringify(value)?.length ?? 0);
  if (bytes > OVIE_OPERATING_KV_ROW_BUDGET_BYTES) {
    void captureWarning('ovie_operating_kv row over size budget', undefined, {
      keyPrefix: key.split(':').slice(0, 4).join(':'),
      bytes,
      budget: OVIE_OPERATING_KV_ROW_BUDGET_BYTES,
    });
  }
}

/** Row reads and writes on ovie_operating_kv, shared by Ovie and customer code. */
export const operatingRows = {
  async get(key: string): Promise<unknown | null> {
    const rows = await db
      .select({ value: ovieOperatingKv.value })
      .from(ovieOperatingKv)
      .where(eq(ovieOperatingKv.key, key))
      .limit(1);
    return rows[0]?.value ?? null;
  },
  async getMany(keys: readonly string[]): Promise<Map<string, unknown>> {
    if (keys.length === 0) return new Map<string, unknown>();
    const rows = await db
      .select({ key: ovieOperatingKv.key, value: ovieOperatingKv.value })
      .from(ovieOperatingKv)
      .where(inArray(ovieOperatingKv.key, [...keys]));
    return new Map(rows.map(row => [row.key, row.value]));
  },
  async set(key: string, value: unknown): Promise<void> {
    warnIfOverBudget(key, value);
    const now = new Date();
    await db
      .insert(ovieOperatingKv)
      .values({ key, value, updatedAt: now })
      .onConflictDoUpdate({
        target: ovieOperatingKv.key,
        set: { value, updatedAt: now },
      });
  },
  async setIfAbsent(key: string, value: unknown): Promise<boolean> {
    warnIfOverBudget(key, value);
    const now = new Date();
    const rows = await db
      .insert(ovieOperatingKv)
      .values({ key, value, updatedAt: now })
      .onConflictDoNothing({ target: ovieOperatingKv.key })
      .returning({ key: ovieOperatingKv.key });
    return rows.length === 1;
  },
  async compareAndSet(
    key: string,
    expectedValue: unknown,
    nextValue: unknown
  ): Promise<boolean> {
    warnIfOverBudget(key, nextValue);
    const rows = await db
      .update(ovieOperatingKv)
      .set({ value: nextValue, updatedAt: new Date() })
      .where(
        and(
          eq(ovieOperatingKv.key, key),
          eq(ovieOperatingKv.value, expectedValue)
        )
      )
      .returning({ key: ovieOperatingKv.key });
    return rows.length === 1;
  },
};

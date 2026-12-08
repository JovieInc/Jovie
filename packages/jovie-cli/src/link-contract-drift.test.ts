import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  LINK_ERROR_CODES,
  LINK_EXIT_CODES,
  LINK_KINDS,
  LINK_QUERY_MAX,
  LINK_STATUSES,
} from './link.js';

/*
 * The CLI ships on its own and copies `apps/web/lib/smart-link-mvp/contract.ts`
 * by hand (JOV-16518, TIM-10 F11). This guard fails the CLI lane the moment the
 * two disagree, so a server-side contract change can never silently break the
 * published client.
 */
const contract = await readFile(
  new URL('../../../apps/web/lib/smart-link-mvp/contract.ts', import.meta.url),
  'utf8'
);

function exported(name: string): string {
  const match = new RegExp(`export const ${name}\\s*=\\s*([^;]+);`).exec(
    contract
  );
  if (!match) throw new Error(`contract.ts no longer exports ${name}`);
  return match[1]!.trim();
}

function quoted(value: string): string[] {
  return [...value.matchAll(/'([^']*)'/g)].map(match => match[1]!);
}

function enumOf(name: string): string[] {
  const match = new RegExp(`\\b${name}: z\\.enum\\(\\[([^\\]]+)\\]\\)`).exec(
    contract
  );
  if (!match) throw new Error(`contract.ts no longer declares ${name}`);
  return quoted(match[1]!);
}

describe('link contract drift', () => {
  it('keeps the same query bound', () => {
    expect(Number(exported('LINK_QUERY_MAX'))).toBe(LINK_QUERY_MAX);
  });

  it('keeps the same error codes and one exit code each', () => {
    expect(quoted(exported('LINK_ERROR_CODES'))).toEqual([...LINK_ERROR_CODES]);
    expect(Object.keys(LINK_EXIT_CODES).sort()).toEqual(
      [...LINK_ERROR_CODES].sort()
    );
  });

  it('keeps the same kinds and result statuses', () => {
    expect(enumOf('kind')).toEqual([...LINK_KINDS]);
    expect(enumOf('status')).toEqual([...LINK_STATUSES]);
  });
});

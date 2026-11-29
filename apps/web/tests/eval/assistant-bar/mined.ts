/**
 * The frozen case bank: hand-written cases plus cases mined from failures
 * (./fixtures/cases-mined.json, appended by ./mine.ts and landed through a PR of its
 * own, so the change a case judges can never edit it).
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_BAR_CASES, type AssistantBarCase } from './fixtures/cases';

export interface MinedCase extends AssistantBarCase {
  /** Where it came from: `eval:<case id>` or `trace:<flagged trace id>`. */
  readonly source: string;
  readonly minedAt: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));

export function loadMinedCases(
  path = join(HERE, 'fixtures', 'cases-mined.json')
): MinedCase[] {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  if (!Array.isArray(raw)) throw new Error('cases-mined.json must be an array');
  return raw as MinedCase[];
}

export function allCases(): readonly AssistantBarCase[] {
  const seen = new Set<string>();
  const out: AssistantBarCase[] = [];
  for (const c of [...ASSISTANT_BAR_CASES, ...loadMinedCases()]) {
    if (seen.has(c.id))
      throw new Error(`duplicate assistant-bar case id ${c.id}`);
    seen.add(c.id);
    out.push(c);
  }
  return out;
}

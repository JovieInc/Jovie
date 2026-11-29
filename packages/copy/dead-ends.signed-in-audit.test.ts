import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanCopy } from './dead-ends';

/**
 * Signed-in /app audit (2026-11-28), findings DE-01..DE-05. Each of these
 * artist-facing files used to explain a capability that was off instead of
 * hiding the control. They must carry no dead-end copy at all, so a later
 * edit cannot re-grandfather them through the baseline.
 */
const AUDITED_FILES = [
  // DE-01: release tasks, metadata agent
  'apps/web/components/features/dashboard/release-tasks/MetadataAgentPanel.tsx',
  // DE-02: chat composer dictation
  'apps/web/components/jovie/components/ChatComposerToolbar.tsx',
  'apps/web/components/jovie/components/ChatInput.tsx',
  // DE-03: identity workspace
  'apps/web/app/app/(shell)/profiles/ProfilesWorkspace.tsx',
  // DE-04: library catalog cells and entity cards
  'apps/web/components/features/library/library-catalog-columns.tsx',
  'apps/web/components/organisms/entity-card/adapters.ts',
  // DE-05: tasks release panel
  'apps/web/components/features/dashboard/tasks/TasksPageClient.tsx',
] as const;

const ROOT = new URL('../../', import.meta.url);

describe('signed-in audit dead ends stay fixed (JOV-INV-046)', () => {
  it.each(AUDITED_FILES)('%s renders no dead-end copy', path => {
    const source = readFileSync(fileURLToPath(new URL(path, ROOT)), 'utf8');
    const findings = scanCopy(path, source).map(
      finding => `${finding.line}: ${finding.value}`
    );
    expect(findings).toEqual([]);
  });
});

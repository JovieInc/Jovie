import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { resolveMonorepoRoot } from '@/lib/filesystem-paths';
import { compilePlaybookToSkill } from './compile';
import { validatePlaybookSource } from './schema';

it('compiles the illustrative Smart Links review into a preparation-only draft', () => {
  const source = readFileSync(
    join(
      resolveMonorepoRoot(),
      'docs/playbooks/fixtures/smart-link-private-preview.playbook.md'
    ),
    'utf8'
  );
  const validated = validatePlaybookSource(source);
  if (!validated.ok) {
    throw new Error(JSON.stringify(validated.errors));
  }

  const { definition } = validated;
  expect(definition.requiredTools).toEqual([]);
  expect(definition.requiredConnectors).toEqual([]);
  expect(definition.requiredEntitlements).toEqual([]);
  expect(definition.steps.map(step => step.kind)).toEqual(['prompt']);

  const result = compilePlaybookToSkill(definition, { source });
  expect(result).toMatchObject({
    ok: true,
    skill: {
      id: 'smart-link-private-preview',
      version: '0.1.0',
      lifecycle: 'draft',
      metadata: {
        evalSeedNames:
          'exact-release-unclaimed,ambiguous-release,public-link-only',
        playbookSourceSha256: createHash('sha256').update(source).digest('hex'),
      },
    },
  });
});

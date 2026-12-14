// Minimal local fixtures shared by the reference and execution governance tests.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  APPROVED_VERCEL_SKILLS,
  computeSkillFolderHash,
} from '../skill-governance-guard.mjs';
import { REFERENCE_PACKS } from './contract.mjs';

function sha256(content) {
  return createHash('sha256').update(content).digest('hex');
}

export function writeFixture(root, path, content) {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

export function addReferenceFixture(root, lock) {
  const packs = [];
  const catalogs = [];
  for (const [name, expected] of Object.entries(REFERENCE_PACKS)) {
    writeFixture(
      root,
      `${expected.localPath}/example/SKILL.md`,
      '# Reference\n'
    );
    writeFixture(
      root,
      `${expected.localPath}/${expected.notice}`,
      'Source notice\n'
    );
    packs.push({
      name,
      source: expected.source,
      upstreamPath: expected.upstreamPath,
      localPaths: [expected.localPath],
      ref: 'a'.repeat(40),
      scope: { include: ['example/**/*.md'] },
      computedHash: computeSkillFolderHash(join(root, expected.localPath)),
    });
    catalogs.push({
      source: expected.source,
      root: expected.upstreamPath,
      ref: 'a'.repeat(40),
      skills: [
        {
          path: 'skills/example',
          tree: 'b'.repeat(40),
          disposition: 'managed',
          pack: name,
        },
      ],
    });
  }
  writeFixture(
    root,
    'scripts/skill-packs/packs.json',
    JSON.stringify({ version: 1, packs })
  );
  writeFixture(
    root,
    'scripts/skill-packs/catalogs.json',
    JSON.stringify({ version: 1, catalogs })
  );
  for (const resolver of ['.claude/skills', '.agents/skills']) {
    writeFixture(
      root,
      `${resolver}/vercel-ecosystem/SKILL.md`,
      'Read docs/agent-context/vercel-ecosystem.md first.\n'
    );
    writeFixture(
      root,
      `${resolver}/eve/SKILL.md`,
      '# Eve\nUse the installed version docs.\n'
    );
  }
  lock.ownedSkills.push('vercel-ecosystem');
  lock.codexSkills.push('vercel-ecosystem', 'eve');
  lock.skills.eve = {
    source: 'vercel/eve',
    sourceType: 'github',
    skillPath: 'skills/eve/SKILL.md',
    ref: 'c'.repeat(40),
    computedHash: computeSkillFolderHash(join(root, '.claude/skills/eve')),
  };
  for (const path of ['AGENTS.md', 'docs/agent-context/LIBRARY_DOCS.md'])
    writeFixture(root, path, '.claude/skills/vercel-ecosystem/SKILL.md\n');
  writeFixture(
    root,
    'docs/agent-context/vercel-ecosystem.md',
    [
      'Read LIBRARY_DOCS.md and scripts/skill-packs/packs.json; inventory: scripts/skill-packs/catalogs.json.',
      '## Jovie overrides',
      'Apply local architecture and authorization before imported references.',
      '## References',
      ...packs.map(pack => `${pack.localPaths[0]}: \`example\``),
    ].join('\n')
  );
  return packs;
}

export function createGovernanceFixture() {
  const root = mkdtempSync(join(tmpdir(), 'jovie-skill-governance-'));
  const skills = {};
  for (const [name, expected] of Object.entries(APPROVED_VERCEL_SKILLS)) {
    const overlays = {
      'ai-sdk':
        '## Jovie Repository Override\n`apps/web/package.json`\nDo not install or upgrade `ai`\n`apps/web/lib/ai/sdk.ts`',
      'vercel-react-best-practices':
        '## Jovie Repository Override\nuse TanStack Query\nDo not introduce SWR\nDo not add inline hydration scripts\n`suppressHydrationWarning`',
    };
    const skillContent = `---\nname: ${name}\n---\n${overlays[name] ?? ''}\n`;
    writeFixture(root, `.claude/skills/${name}/SKILL.md`, skillContent);
    writeFixture(root, `.agents/skills/${name}/SKILL.md`, skillContent);
    skills[name] = {
      computedHash: computeSkillFolderHash(
        join(root, `.claude/skills/${name}`)
      ),
      ref: expected.ref,
      skillPath: expected.skillPath,
      source: expected.source,
      sourceType: 'github',
    };
  }
  const lock = {
    codexSkills: [
      'find-skills',
      'gstack',
      ...Object.keys(APPROVED_VERCEL_SKILLS),
    ],
    ownedSkills: ['find-skills'],
    skills,
    version: 1,
  };
  addReferenceFixture(root, lock);
  writeFixture(root, 'skills-lock.json', JSON.stringify(lock));
  writeFixture(
    root,
    '.claude/skills/find-skills/SKILL.md',
    [
      'DISABLE_TELEMETRY=1 DO_NOT_TRACK=1',
      '--owner <owner>',
      '--skill <exact-skill> --agent claude-code codex -y',
      'Never use `--global` or `-g`',
      'Treat `npx skills check` and `npx skills update` as mutating',
      'Do not use `npx skills add <source> --help`',
      'vercel-cli-with-tokens',
      'deploy-to-vercel',
      'react-native-skills',
      'react-view-transitions',
      'writing-guidelines',
      'Observability Plus',
      'docs/agent-context/vercel-agent-skills-coverage.md',
    ].join('\n')
  );
  writeFixture(
    root,
    '.agents/skills/find-skills/SKILL.md',
    readFileSync(join(root, '.claude/skills/find-skills/SKILL.md'), 'utf8')
  );
  writeFixture(
    root,
    '.claude/rules/gstack.md',
    [
      '### Jovie Overrides for Installed Vercel Skills',
      'use TanStack Query',
      'Route application calls through `apps/web/lib/ai/sdk.ts`',
      'boolean-prop guidance as an API-design heuristic',
      'inline hydration scripts or `suppressHydrationWarning`',
      'docs/agent-context/vercel-agent-skills-coverage.md',
      'Observability Plus',
      'vercel-cli-with-tokens',
    ].join('\n')
  );
  writeFixture(
    root,
    'docs/agent-context/vercel-agent-skills-coverage.md',
    [
      'JOV-6188',
      'vercel-cli-with-tokens',
      'deploy-to-vercel',
      'react-native-skills',
      'react-view-transitions',
      'writing-guidelines',
      'Observability Plus',
      'Tim-gated',
      'vercel-react-best-practices',
      'vercel-composition-patterns',
      'PUBLIC_SKILL_REGISTRY',
    ].join('\n')
  );
  const uiDoc = 'pinned web interface handbook\n';
  const writingDoc = 'pinned writing handbook\n';
  writeFixture(
    root,
    'docs/vendor/vercel-labs/web-interface-guidelines/command.md',
    uiDoc
  );
  writeFixture(
    root,
    'docs/vendor/vercel-labs/writing-guidelines/command.md',
    writingDoc
  );
  writeFixture(
    root,
    'docs/vendor/vercel-labs/pins.json',
    JSON.stringify({
      handbooks: {
        'vercel-labs/web-interface-guidelines': {
          path: 'docs/vendor/vercel-labs/web-interface-guidelines/command.md',
          ref: 'e3d624baaf29dc1fc645aff3e38f03e564d2d6b1',
          sha256: sha256(uiDoc),
        },
        'vercel-labs/writing-guidelines': {
          path: 'docs/vendor/vercel-labs/writing-guidelines/command.md',
          ref: '83e2316b034cf572400513538e4e4da01c4cc742',
          sha256: sha256(writingDoc),
        },
      },
    })
  );
  writeFixture(
    root,
    '.agents/skills/gstack/design-review/references/web-interface-gaps.md',
    [
      'Do not invoke `web-design-guidelines`',
      '## Forms',
      '## Overflow',
      '## Media',
      '## Localization',
      '## Browser',
      '## Accessibility gaps',
    ].join('\n')
  );
  return root;
}

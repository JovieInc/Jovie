// Local policy for skill execution and the deferred, pinned reference bundles.
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

export const REQUIRED_FIND_SKILL_PHRASES = [
  'DISABLE_TELEMETRY=1 DO_NOT_TRACK=1',
  '--owner <owner>',
  '--skill <exact-skill> --agent claude-code codex -y',
  'Never use `--global` or `-g`',
  'Treat `npx skills check` and `npx skills update` as',
  'Do not use `npx skills add <source> --help`',
  'vercel-cli-with-tokens',
  'deploy-to-vercel',
  'react-native-skills',
  'react-view-transitions',
  'writing-guidelines',
  'Observability Plus',
  'docs/agent-context/vercel-agent-skills-coverage.md',
];

export const REQUIRED_OVERLAY_PHRASES = [
  '### Jovie Overrides for Installed Vercel Skills',
  'use TanStack Query',
  'Route application calls through `apps/web/lib/ai/sdk.ts`',
  'boolean-prop guidance as an API-design heuristic',
  'inline hydration scripts or `suppressHydrationWarning`',
  'docs/agent-context/vercel-agent-skills-coverage.md',
  'Observability Plus',
  'vercel-cli-with-tokens',
];

export const DENIED_VERCEL_SKILLS = Object.freeze([
  'vercel-cli-with-tokens',
  'deploy-to-vercel',
  'react-native-skills',
  'vercel-react-native-skills',
  'react-view-transitions',
  'vercel-react-view-transitions',
  'writing-guidelines',
  'web-design-guidelines',
  'vercel-optimize',
]);

export const COVERAGE_MAP_PATH =
  'docs/agent-context/vercel-agent-skills-coverage.md';
export const VERCEL_LABS_PINS_PATH = 'docs/vendor/vercel-labs/pins.json';
export const WEB_INTERFACE_GAPS_PATH =
  '.agents/skills/gstack/design-review/references/web-interface-gaps.md';

export const REQUIRED_COVERAGE_MAP_PHRASES = [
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
];

export const REQUIRED_HANDBOOK_PINS = [
  'vercel-labs/web-interface-guidelines',
  'vercel-labs/writing-guidelines',
];

export const IMPORT_HAZARD_PATTERNS = [
  {
    id: 'swr-import',
    re: /\bfrom\s+['"]swr(?:\/[^'"]*)?['"]|\bfrom\s+['"]@vercel\/swr['"]|\buseSWR(?:Mutation|Subscription)?\b/,
    message: 'imported skill must not introduce SWR; Jovie uses TanStack Query',
  },
  {
    id: 'printenv-token',
    re: /printenv\s+VERCEL_TOKEN|grep\s+['"]?VERCEL_TOKEN|grep\s+.*\.env.*VERCEL_TOKEN|VERCEL_TOKEN=\$\(printenv/,
    message: 'imported skill must not printenv/grep VERCEL_TOKEN from .env',
  },
  {
    id: 'skip-url-verify',
    re: /skip(?:ping)?\s+(?:deployment\s+)?URL\s+verif|do not verify (?:the )?(?:deployment )?URL|bypass(?:es)? (?:deployment )?URL verif/i,
    message: 'imported skill must not bypass deployment URL verification',
  },
  {
    id: 'enable-observability-plus',
    re: /Enable Observability Plus|enable Observability Plus|Observability Plus.{0,40}(?:turn on|enable|upgrade|paid)/i,
    message:
      'imported skill must not enable Observability Plus or paid Vercel products',
  },
  {
    id: 'override-design-rules',
    re: /(?:override|supersede|replace)\s+(?:DESIGN\.md|design-canonical|Jovie design)/i,
    message: 'imported skill must not override Jovie design rules',
  },
  {
    id: 'expand-task-scope',
    re: /Implement \*\*all\*\* applicable patterns|do not ask which issues to fix/i,
    message:
      'imported skill must not expand task scope beyond the assigned candidate',
  },
];

export const RUNTIME_MAIN_FETCH =
  /raw\.githubusercontent\.com\/vercel-labs\/(?:web-interface-guidelines|writing-guidelines)\/main\/command\.md/;

export const REQUIRED_EXECUTED_SKILL_OVERLAYS = Object.freeze({
  'ai-sdk': [
    '## Jovie Repository Override',
    '`apps/web/package.json`',
    'Do not install or upgrade `ai`',
    '`apps/web/lib/ai/sdk.ts`',
  ],
  'vercel-react-best-practices': [
    '## Jovie Repository Override',
    'use TanStack Query',
    'Do not introduce SWR',
    'Do not add inline hydration scripts',
    '`suppressHydrationWarning`',
  ],
});

export const REFERENCE_PACKS = Object.freeze({
  'vercel-agent-guides-reference': Object.freeze({
    source: 'vercel-labs/agent-skills',
    upstreamPath: 'skills',
    localPath: 'docs/vendor/vercel/agent-skills',
    notice: 'UPSTREAM_README.md',
  }),
  'vercel-platform-reference': Object.freeze({
    source: 'vercel/vercel-plugin',
    upstreamPath: 'skills',
    localPath: 'docs/vendor/vercel/plugin',
    notice: 'LICENSE',
  }),
  'next-workflows-reference': Object.freeze({
    source: 'vercel/next.js',
    upstreamPath: 'skills',
    localPath: 'docs/vendor/vercel/next',
    notice: 'LICENSE',
  }),
});

const PACKS_PATH = 'scripts/skill-packs/packs.json';
const CATALOGS_PATH = 'scripts/skill-packs/catalogs.json';
const GUIDE_PATH = 'docs/agent-context/vercel-ecosystem.md';
const ROUTER_PATH = '.claude/skills/vercel-ecosystem/SKILL.md';
const SHA = /^[a-f0-9]{40}$/;
const HASH = /^[a-f0-9]{64}$/;
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const REFERENCE_LINK =
  /docs\/vendor\/vercel\/|\.claude\/skills\/(?:ai-sdk|eve|vercel-(?:react-best-practices|composition-patterns))\//;

function readRequired(root, path, errors) {
  try {
    if (!lstatSync(resolve(root, path)).isFile())
      throw new Error('expected a regular file');
    return readFileSync(resolve(root, path), 'utf8');
  } catch (error) {
    errors.push(
      `${path}: required file is missing or unreadable (${error.message})`
    );
    return '';
  }
}

function readManifest(root, path, field, errors) {
  const text = readRequired(root, path, errors);
  try {
    const parsed = JSON.parse(text);
    if (parsed?.version !== 1 || !Array.isArray(parsed[field]))
      throw new Error(`expected version 1 with ${field}`);
    return parsed[field];
  } catch (error) {
    errors.push(`${path}: invalid manifest (${error.message})`);
    return [];
  }
}

function managedDirectories(pack, expected, catalogs, errors) {
  const includes = pack.scope?.include;
  const directories = new Set();
  if (!Array.isArray(includes) || includes.length === 0) {
    errors.push(
      `${pack.name}: reference scope must list explicit Markdown skill directories`
    );
  } else {
    for (const pattern of includes) {
      const name =
        typeof pattern === 'string' && pattern.endsWith('/**/*.md')
          ? pattern.slice(0, -8)
          : '';
      if (!SKILL_NAME.test(name) || directories.has(name))
        errors.push(
          `${pack.name}: invalid or duplicate reference scope ${pattern}`
        );
      else directories.add(name);
    }
  }
  if (
    pack.scope?.exclude !== undefined &&
    (!Array.isArray(pack.scope.exclude) || pack.scope.exclude.length > 0)
  )
    errors.push(
      `${pack.name}: reference scopes must not hide files with exclusions`
    );
  const matches = catalogs.filter(
    entry =>
      entry?.source === expected.source && entry.root === expected.upstreamPath
  );
  const managed = new Set();
  if (
    matches.length !== 1 ||
    !SHA.test(matches[0]?.ref ?? '') ||
    !Array.isArray(matches[0]?.skills)
  ) {
    errors.push(`${pack.name}: requires one pinned source catalog`);
  } else {
    for (const entry of matches[0].skills.filter(
      entry => entry?.pack === pack.name
    )) {
      const name =
        typeof entry.path === 'string'
          ? entry.path.slice(expected.upstreamPath.length + 1)
          : '';
      if (
        entry.disposition !== 'managed' ||
        entry.path !== `${expected.upstreamPath}/${name}` ||
        !SKILL_NAME.test(name) ||
        !SHA.test(entry.tree ?? '') ||
        managed.has(name)
      )
        errors.push(
          `${pack.name}: invalid managed catalog entry ${entry.path}`
        );
      else managed.add(name);
    }
  }
  if (
    managed.size === 0 ||
    [...directories].sort().join('|') !== [...managed].sort().join('|')
  )
    errors.push(
      `${pack.name}: reference scope must exactly match managed catalog directories`
    );
  return directories;
}

function scanReferenceTree(root, expected, directories, errors) {
  const before = errors.length;
  const files = new Set();
  try {
    // Check ancestors too: a symlink above the pack must not escape its scope.
    let parent = root;
    for (const segment of expected.localPath.split('/')) {
      parent = resolve(parent, segment);
      if (!lstatSync(parent).isDirectory())
        throw new Error(
          'reference roots and ancestors must be real directories, never symlinks'
        );
    }
    const visit = (directory, prefix = '') => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        const absolute = resolve(directory, entry.name);
        const stat = lstatSync(absolute);
        if (
          stat.isSymbolicLink() ||
          ['.git', 'node_modules'].includes(entry.name) ||
          (!stat.isDirectory() && !stat.isFile())
        ) {
          errors.push(
            `${expected.localPath}/${path}: reference trees must not contain symlinks, hash-ignored directories or special files`
          );
        } else if (stat.isDirectory()) {
          if (!directories.has(path.split('/')[0]))
            errors.push(
              `${expected.localPath}/${path}: directory is outside the managed reference scope`
            );
          else visit(absolute, path);
        } else {
          const notice =
            !prefix && ['LICENSE', 'UPSTREAM_README.md'].includes(path);
          if (
            (!notice &&
              (!path.endsWith('.md') ||
                !directories.has(path.split('/')[0]))) ||
            (stat.mode & 0o111) !== 0
          )
            errors.push(
              `${expected.localPath}/${path}: only non-executable Markdown and source notices are allowed`
            );
          files.add(path);
        }
      }
    };
    visit(resolve(root, expected.localPath));
    for (const name of directories) {
      if (!files.has(`${name}/SKILL.md`))
        errors.push(
          `${expected.localPath}/${name}/SKILL.md: managed reference entry is missing`
        );
    }
    if (!files.has(expected.notice))
      errors.push(
        `${expected.localPath}/${expected.notice}: source notice is missing`
      );
  } catch (error) {
    errors.push(
      `${expected.localPath}: cannot inspect reference tree (${error.message})`
    );
  }
  return errors.length === before;
}

function assertResolverParity(root, lock, computeSkillFolderHash, errors) {
  if (
    !lock.ownedSkills?.includes('vercel-ecosystem') ||
    lock.skills?.['vercel-ecosystem']
  )
    errors.push(
      'vercel-ecosystem: router must remain inventoried as Jovie-owned'
    );
  const eve = lock.skills?.eve;
  if (
    eve?.source !== 'vercel/eve' ||
    eve.sourceType !== 'github' ||
    eve.skillPath !== 'skills/eve/SKILL.md' ||
    !SHA.test(eve.ref ?? '')
  )
    errors.push(
      'eve: canonical pinned vercel/eve skill must remain inventoried'
    );
  for (const name of ['vercel-ecosystem', 'eve']) {
    if (!lock.codexSkills?.includes(name))
      errors.push(
        `${name}: required Codex resolver inventory entry is missing`
      );
    const copies = ['.claude/skills', '.agents/skills'].map(resolver => {
      const path = `${resolver}/${name}`;
      if (!readRequired(root, `${path}/SKILL.md`, errors)) return '';
      try {
        return computeSkillFolderHash(resolve(root, path));
      } catch (error) {
        errors.push(`${path}: cannot hash resolver content (${error.message})`);
        return '';
      }
    });
    if (copies[0] !== copies[1])
      errors.push(
        `${name}: Claude and Codex resolver copies must be byte-identical`
      );
  }
}

function assertReferenceRouting(root, routed, errors) {
  const router = readRequired(root, ROUTER_PATH, errors);
  const guide = readRequired(root, GUIDE_PATH, errors);
  const guideLink = router.indexOf(GUIDE_PATH);
  const routerReference = router.search(REFERENCE_LINK);
  if (guideLink < 0 || (routerReference >= 0 && guideLink > routerReference))
    errors.push(
      `${ROUTER_PATH}: route through the Jovie ecosystem guide before upstream references`
    );
  const overlay = guide.search(/^## Jovie overrides\s*$/m);
  const firstReference = guide.search(REFERENCE_LINK);
  if (overlay < 0 || firstReference < 0 || overlay > firstReference)
    errors.push(
      `${GUIDE_PATH}: Jovie overrides must precede upstream reference routing`
    );
  for (const path of [PACKS_PATH, CATALOGS_PATH, 'LIBRARY_DOCS.md']) {
    if (!guide.includes(path))
      errors.push(`${GUIDE_PATH}: missing required route ${path}`);
  }
  for (const [path, names] of routed) {
    if (!guide.includes(path))
      errors.push(`${GUIDE_PATH}: missing reference directory route ${path}`);
    for (const name of names) {
      if (!guide.includes(`\`${name}\``))
        errors.push(`${GUIDE_PATH}: missing managed skill route ${name}`);
    }
  }
  for (const path of ['AGENTS.md', 'docs/agent-context/LIBRARY_DOCS.md']) {
    if (!readRequired(root, path, errors).includes(ROUTER_PATH))
      errors.push(`${path}: must expose the Vercel ecosystem router`);
  }
}

/** Fail closed: pins, scopes and the owned routing layer are one contract. */
export function assertReferenceContract(
  { root, lock, computeSkillFolderHash },
  errors = []
) {
  const packs = readManifest(root, PACKS_PATH, 'packs', errors);
  const catalogs = readManifest(root, CATALOGS_PATH, 'catalogs', errors);
  const routed = [];
  for (const [name, expected] of Object.entries(REFERENCE_PACKS)) {
    const matches = packs.filter(pack => pack?.name === name);
    if (matches.length !== 1) {
      errors.push(
        `${name}: exactly one required reference pack must be configured`
      );
      continue;
    }
    const pack = matches[0];
    if (
      pack.source !== expected.source ||
      pack.upstreamPath !== expected.upstreamPath ||
      JSON.stringify(pack.localPaths) !== JSON.stringify([expected.localPath])
    )
      errors.push(
        `${name}: source, upstreamPath and localPaths must match the reviewed reference mapping`
      );
    if (!SHA.test(pack.ref ?? ''))
      errors.push(`${name}: expected a 40-character immutable ref`);
    if (!HASH.test(pack.computedHash ?? ''))
      errors.push(`${name}: expected a 64-character computedHash pin`);
    const directories = managedDirectories(pack, expected, catalogs, errors);
    routed.push([expected.localPath, directories]);
    if (scanReferenceTree(root, expected, directories, errors)) {
      try {
        if (
          computeSkillFolderHash(resolve(root, expected.localPath)) !==
          pack.computedHash
        )
          errors.push(`${name}: computedHash does not match reference content`);
      } catch (error) {
        errors.push(
          `${name}: cannot hash reference content (${error.message})`
        );
      }
    }
    for (const other of packs.filter(other => other?.name !== name)) {
      for (const path of Array.isArray(other?.localPaths)
        ? other.localPaths
        : []) {
        if (typeof path !== 'string') continue;
        const target = resolve(root, path);
        const reference = resolve(root, expected.localPath);
        if (
          target === reference ||
          target.startsWith(`${reference}${sep}`) ||
          reference.startsWith(`${target}${sep}`)
        )
          errors.push(
            `${other.name}: another pack must not write the ${name} reference tree`
          );
      }
    }
  }
  try {
    const roots = new Set(
      Object.values(REFERENCE_PACKS).map(pack =>
        pack.localPath.split('/').at(-1)
      )
    );
    for (const entry of readdirSync(resolve(root, 'docs/vendor/vercel'))) {
      if (!roots.has(entry))
        errors.push(`docs/vendor/vercel/${entry}: unregistered reference root`);
    }
  } catch (error) {
    errors.push(
      `docs/vendor/vercel: required reference roots are unreadable (${error.message})`
    );
  }
  assertResolverParity(root, lock, computeSkillFolderHash, errors);
  assertReferenceRouting(root, routed, errors);
  return errors;
}

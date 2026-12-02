import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Real Git histories for the existing compiler and learned-method tests.
// Callers retain their test runner's cleanup hook.
export function createCompilationReplayFixture() {
  const root = mkdtempSync(join(tmpdir(), 'jovie-lesson-replay-'));
  const git = args =>
    execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  const put = (path, value) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(
      join(root, path),
      typeof value === 'string' ? value : JSON.stringify(value)
    );
  };
  const invariant = {
    id: 'JOV-INV-999',
    title: 'fixture',
    statement: 'fixture invariant',
    scope: { products: ['Jovie'], surfaces: ['scripts'] },
    authority: { owner: 'Ops', approvedBy: 'Founder' },
    effective: { date: '2026-10-15', version: 1 },
    precedence: 1,
    policy: { key: 'fixture.only', value: true },
    lifecycle: { state: 'adopted' },
    enforcementConsumers: [{ name: 'fixture', path: 'scripts/guard.mjs' }],
    evidence: {
      tests: [{ name: 'valid control', path: 'scripts/guard.test.mjs' }],
      deliberateRed: [
        { name: 'deliberate red', path: 'scripts/guard.test.mjs' },
      ],
    },
  };
  const registry = {
    schema: 'jovie-invariant-registry/v1',
    invariants: [invariant],
  };
  const broken = structuredClone(registry);
  broken.invariants.push(structuredClone(invariant));
  put(
    'canon/invariants.jsonl',
    `${JSON.stringify({ schema: registry.schema })}\n${JSON.stringify(invariant)}\n`
  );
  put('scripts/guard.mjs', '// JOV-INV-999');
  put('scripts/guard.test.mjs', '// valid control; deliberate red');
  put('policy.json', broken);
  put('fixtures/failure.json', { type: 'historical-defect' });
  put('fixtures/control.json', registry);
  put('fixtures/sibling.json', { type: 'historical-defect' });
  put('README.md', 'prose is not executable');
  symlinkSync('/etc/passwd', join(root, 'unsafe-link'));
  git(['init', '-q']);
  git(['config', 'user.name', 'Replay fixture']);
  git(['config', 'user.email', 'replay@example.invalid']);
  git(['add', '.']);
  git(['commit', '-qm', 'fixture origin']);
  const origin = git(['rev-parse', 'HEAD']);
  put('policy.json', registry);
  git(['add', '.']);
  git(['commit', '-qm', 'fixture candidate']);
  const head = git(['rev-parse', 'HEAD']);
  return { root, put, invariant, origin, head };
}

export function createMethodReplayFixture() {
  const replayRoot = mkdtempSync(join(tmpdir(), 'jovie-method-consumption-'));
  const replayGit = args =>
    execFileSync('git', ['-C', replayRoot, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const putReplay = (path, value) => {
    mkdirSync(join(replayRoot, path, '..'), { recursive: true });
    writeFileSync(
      join(replayRoot, path),
      typeof value === 'string' ? value : JSON.stringify(value)
    );
  };
  const methodInvariant = {
    id: 'JOV-INV-999',
    title: 'fixture method',
    statement: 'unique fixture policy identity',
    scope: { products: ['Jovie'], surfaces: ['scripts'] },
    authority: { owner: 'Ops', approvedBy: 'Founder' },
    effective: { date: '2026-10-15', version: 1 },
    precedence: 1,
    policy: { key: 'fixture.only', value: true },
    lifecycle: { state: 'adopted' },
    enforcementConsumers: [{ name: 'method', path: 'methods.json' }],
    evidence: {
      tests: [{ name: 'valid control', path: 'method.test.mjs' }],
      deliberateRed: [{ name: 'deliberate red', path: 'method.test.mjs' }],
    },
  };
  const validPolicy = {
    schema: 'jovie-invariant-registry/v1',
    invariants: [methodInvariant],
  };
  const invalidPolicy = {
    ...validPolicy,
    invariants: [methodInvariant, methodInvariant],
  };
  putReplay(
    'canon/invariants.jsonl',
    JSON.stringify({ schema: validPolicy.schema }) +
      '\n' +
      JSON.stringify(methodInvariant) +
      '\n'
  );
  putReplay('method.test.mjs', '// valid control; deliberate red');
  putReplay('methods.json', { preferred: 'method-1', policy: invalidPolicy });
  putReplay('origin.json', { valid: false });
  putReplay('control.json', { valid: true });
  replayGit(['init', '-q']);
  replayGit(['config', 'user.name', 'Method replay']);
  replayGit(['config', 'user.email', 'replay@example.invalid']);
  replayGit(['add', '.']);
  replayGit(['commit', '-qm', 'fixture origin']);
  const methodOrigin = replayGit(['rev-parse', 'HEAD']);
  putReplay('methods.json', { preferred: 'method-7', policy: validPolicy });
  replayGit(['add', '.']);
  replayGit(['commit', '-qm', 'fixture candidate']);
  const methodHead = replayGit(['rev-parse', 'HEAD']);
  const methodSource = readFileSync(join(replayRoot, 'methods.json'), 'utf8');
  return {
    replayRoot,
    validPolicy,
    invalidPolicy,
    methodOrigin,
    methodHead,
    methodSource,
  };
}

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { load as yamlLoad } from 'js-yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  REAL_GH_HARNESS_TIMEOUT_MS,
  realGhHarnessTimeoutMs,
  realGhOnlyDirectory,
  realGhVersion,
  resolveRealGh,
  runWithRealGh,
  storedZip,
} from '../real-gh-harness.mjs';

// JOV-7698: the staging receipt fetch is a protected release transition, so
// its gh boundary is proven with the real CLI, not a handwritten stub.
const workflow = readFileSync(
  resolve(
    import.meta.dirname,
    '../../../.github/workflows/staging-controller.yml'
  ),
  'utf8'
);
const receiptStepName = 'Fetch sealed product-lane release receipt';

function extractReceiptFetch(source) {
  const parsed =
    /** @type {{jobs?: {'authorize-staging'?: {steps?: unknown}}} | null | undefined} */ (
      yamlLoad(source)
    );
  const steps = parsed?.jobs?.['authorize-staging']?.steps;
  const matches = Array.isArray(steps)
    ? steps.filter(step => step?.name === receiptStepName)
    : [];
  const step = matches[0];
  if (
    matches.length !== 1 ||
    typeof step.run !== 'string' ||
    !step.run.trim() ||
    step.uses !== undefined
  ) {
    throw new Error(
      `Expected one executable authorize-staging step: ${receiptStepName}`
    );
  }
  return step.run;
}

const currentFetch = extractReceiptFetch(workflow);

it('rejects a missing, ambiguous or non-executable receipt-fetch step', () => {
  for (const steps of [
    [
      {
        name: 'Observe latest-green train versus staging FIFO',
        run: 'echo wrong',
      },
    ],
    [
      { name: receiptStepName, run: 'echo one' },
      { name: receiptStepName, run: 'echo two' },
    ],
    [{ name: receiptStepName, uses: 'actions/checkout@v7' }],
  ]) {
    const source = JSON.stringify({ jobs: { 'authorize-staging': { steps } } });
    expect(() => extractReceiptFetch(source)).toThrow(
      'Expected one executable'
    );
  }
});

// The #20164 form that reached main and broke staging (fixed by #20347).
const brokenFetch = currentFetch.replace(
  /artifact_id="\$\(gh_api \\\n[^\n]*\n[^\n]*\)"/,
  `artifact_id="$(gh api "repos/$REPOSITORY/actions/runs/$SOURCE_CI_RUN_ID/artifacts?per_page=100" \\
  --jq --arg name "$receipt_name" \\
  '[.artifacts[] | select(.expired == false and .name == $name)] | sort_by(.id) | last | .id // empty')"`
);

const gh = resolveRealGh();
if (!gh && process.env.CI) {
  throw new Error('JOV-7698: CI must provide the real gh binary.');
}
const sha = 'a'.repeat(40);
const receiptName = `product-lane-release-${sha}-1`;
const machOMarker = Buffer.from('cffaedfe', 'hex');
const roots = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'staging-receipt-real-gh-'));
  roots.push(root);
  return root;
}

function route(path) {
  if (
    path ===
    `repos/JovieInc/Jovie/actions/artifacts?name=${receiptName}&per_page=100`
  ) {
    return {
      body: {
        artifacts: [
          { id: 5, name: receiptName, expired: false },
          { id: 9, name: receiptName, expired: true },
          { id: 8, name: receiptName, expired: false },
        ],
      },
    };
  }
  if (path === 'repos/JovieInc/Jovie/actions/runs/100/artifacts?per_page=100') {
    return {
      body: { artifacts: [{ id: 8, name: receiptName, expired: false }] },
    };
  }
  if (path === 'repos/JovieInc/Jovie/actions/artifacts/8/zip') {
    return { body: storedZip({ 'release.json': '{"receipt":8}' }) };
  }
  return null;
}

function env(root, extra = {}) {
  return {
    RUNNER_TEMP: root,
    REPOSITORY: 'JovieInc/Jovie',
    EXPECTED_SHA: sha,
    SOURCE_CI_RUN_ID: '100',
    SOURCE_CI_RUN_ATTEMPT: '1',
    ...extra,
  };
}

describe('real gh executable discovery', () => {
  it('prefers native gh, falls back to a native sibling, and rejects wrappers', async () => {
    const shims = workspace();
    const installed = workspace();
    const command = join(shims, 'gh');
    const sibling = join(shims, 'gh.real');
    const ordinary = join(installed, 'gh');
    const wrapper = '#!/bin/sh\nexit 91\n';
    const marker =
      process.platform === 'darwin'
        ? machOMarker
        : Buffer.from(
            process.platform === 'win32' ? '4d5a0000' : '7f454c46',
            'hex'
          );

    writeFileSync(command, wrapper, { mode: 0o755 });
    writeFileSync(sibling, marker, { mode: 0o755 });
    writeFileSync(ordinary, marker, { mode: 0o755 });
    vi.stubEnv('PATH', `${shims}${delimiter}${installed}`);
    try {
      expect(resolveRealGh()).toBe(ordinary);

      rmSync(ordinary);
      expect(resolveRealGh()).toBe(sibling);

      writeFileSync(sibling, wrapper);
      expect(resolveRealGh()).toBeNull();

      writeFileSync(sibling, 'exit 91\n');
      expect(resolveRealGh()).toBeNull();
      await expect(
        runWithRealGh({ script: 'exit 0', route: () => null })
      ).rejects.toThrow('real gh binary is not installed');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.skipIf(!gh)(
    'runs a native gh.real under the name gh against only the loopback fixture',
    async () => {
      const shims = workspace();
      writeFileSync(join(shims, 'gh'), '#!/bin/sh\nexit 91\n', {
        mode: 0o755,
      });
      symlinkSync(realpathSync(gh), join(shims, 'gh.real'));
      const path = `${shims}${delimiter}${process.env.PATH ?? ''}`;
      vi.stubEnv('PATH', shims);
      try {
        const root = workspace();
        const run = await runWithRealGh({
          script: currentFetch,
          env: env(root, { PATH: path }),
          route,
        });
        expect(run.code, run.stderr).toBe(0);
        expect(run.requests).toEqual([
          `GET repos/JovieInc/Jovie/actions/artifacts?name=${receiptName}&per_page=100`,
          'GET repos/JovieInc/Jovie/actions/artifacts/8/zip',
        ]);
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );
});

describe('real gh directory selection', () => {
  it('refuses a directory that cannot occupy one PATH entry', () => {
    const root = workspace();
    const bin = join(root, `real${delimiter}cli`);
    mkdirSync(bin);
    const binary = join(bin, 'gh');
    writeFileSync(binary, machOMarker);
    chmodSync(binary, 0o755);
    expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
  });

  it('resolves a symlink to the canonical CLI-only directory', () => {
    const root = workspace();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const binary = join(bin, 'gh');
    writeFileSync(binary, machOMarker);
    chmodSync(binary, 0o755);
    const link = join(root, 'gh');
    symlinkSync(binary, link);
    expect(realGhOnlyDirectory(link, 'darwin')).toBe(realpathSync(bin));
  });

  it('refuses a canonical executable with a different name', () => {
    const bin = workspace();
    const binary = join(bin, 'other-cli');
    writeFileSync(binary, machOMarker);
    chmodSync(binary, 0o755);
    expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
  });

  it('refuses a non-executable file and a directory named gh', () => {
    const bin = workspace();
    const binary = join(bin, 'gh');
    writeFileSync(binary, machOMarker);
    chmodSync(binary, 0o644);
    expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
    rmSync(binary);
    mkdirSync(binary);
    expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
  });

  it('falls back when its executable directory cannot be enumerated', () => {
    const bin = workspace();
    const binary = join(bin, 'gh');
    writeFileSync(binary, machOMarker);
    chmodSync(binary, 0o755);
    chmodSync(bin, 0o111);
    try {
      expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
    } finally {
      chmodSync(bin, 0o755);
    }
  });

  it('uses only a canonical CLI-only directory on macOS', () => {
    const bin = workspace();
    const binary = join(bin, 'gh');
    writeFileSync(binary, machOMarker);
    chmodSync(binary, 0o755);
    expect(realGhOnlyDirectory(binary, 'darwin')).toBe(realpathSync(bin));
    expect(realGhOnlyDirectory(binary, 'linux')).toBeNull();
    writeFileSync(join(bin, 'node'), 'other executable');
    expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
  });

  it('never selects a script wrapper or missing executable directory', () => {
    const bin = workspace();
    const binary = join(bin, 'gh');
    writeFileSync(binary, '#!/bin/sh\nexit 0\n');
    chmodSync(binary, 0o755);
    expect(realGhOnlyDirectory(binary, 'darwin')).toBeNull();
    expect(realGhOnlyDirectory(join(bin, 'missing'), 'darwin')).toBeNull();
  });
});

describe('real gh harness watchdog', () => {
  it('sizes the budget for CI and honours an explicit override', () => {
    expect(realGhHarnessTimeoutMs({})).toBe(REAL_GH_HARNESS_TIMEOUT_MS.local);
    expect(realGhHarnessTimeoutMs({ CI: 'false' })).toBe(20_000);
    expect(realGhHarnessTimeoutMs({ CI: 'true' })).toBe(90_000);
    const override = { CI: 'true', REAL_GH_HARNESS_TIMEOUT_MS: ' 1500 ' };
    expect(realGhHarnessTimeoutMs(override)).toBe(1500);
    for (const bad of ['0', '-5', '1e3', 'soon'])
      expect(() =>
        realGhHarnessTimeoutMs({ REAL_GH_HARNESS_TIMEOUT_MS: bad })
      ).toThrow(/positive integer/);
  });

  it.skipIf(!gh)(
    'names a fired watchdog instead of a bare null exit',
    async () => {
      const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
      try {
        const run = await runWithRealGh({
          script: 'exec sleep 30',
          route: () => null,
          gh,
          timeoutMs: 200,
        });
        expect(run.code).toBeNull();
        expect(run.timedOut).toBe(true);
        const note = 'real-gh harness killed after 200 ms';
        expect(run.stderr).toContain(note);
        const said = write.mock.calls.some(([c]) => String(c).includes(note));
        expect(said).toBe(true);
      } finally {
        write.mockRestore();
      }
    }
  );
});

describe.skipIf(!gh)('staging receipt fetch under the real gh CLI', () => {
  it('records the exercised boundary version', () => {
    expect(realGhVersion(gh)).toMatch(/^gh version \d+\.\d+\.\d+/);
  });

  it('extracts the #20164 regression from the shipped fetch', () => {
    expect(brokenFetch).not.toBe(currentFetch);
    expect(brokenFetch).toContain('--jq --arg name');
  });

  it('passes the #20347 form: newest unexpired receipt is downloaded', async () => {
    const root = workspace();
    const run = await runWithRealGh({
      script: currentFetch,
      env: env(root),
      route,
      gh,
    });
    expect(run.stderr).toBe('');
    expect(run.code).toBe(0);
    expect(run.requests).toEqual([
      `GET repos/JovieInc/Jovie/actions/artifacts?name=${receiptName}&per_page=100`,
      'GET repos/JovieInc/Jovie/actions/artifacts/8/zip',
    ]);
    expect(
      readFileSync(join(root, 'product-lane-release', 'release.json'), 'utf8')
    ).toBe('{"receipt":8}');
  });

  it('rejects the #20164 form the way production did', async () => {
    const root = workspace();
    const run = await runWithRealGh({
      script: brokenFetch,
      env: env(root),
      route,
      gh,
    });
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain('accepts 1 arg(s), received 4');
    expect(run.requests).toEqual([]);
    expect(existsSync(join(root, 'product-lane-release', 'release.json'))).toBe(
      false
    );
  });

  it('pins the resolved real gh ahead of caller PATH by default', async () => {
    const root = workspace();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), '#!/usr/bin/env bash\nexit 88\n');
    chmodSync(join(bin, 'gh'), 0o755);

    const run = await runWithRealGh({
      script: currentFetch,
      env: env(root, { PATH: `${bin}${delimiter}${process.env.PATH}` }),
      route,
      gh,
    });

    expect(run.code, run.stderr).toBe(0);
    expect(run.requests).toEqual([
      `GET repos/JovieInc/Jovie/actions/artifacts?name=${receiptName}&per_page=100`,
      'GET repos/JovieInc/Jovie/actions/artifacts/8/zip',
    ]);
  });

  it('keeps caller overrides for other executables while running the installed gh', async () => {
    const root = workspace();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'gh'), '#!/bin/sh\nexit 88\n');
    writeFileSync(join(bin, 'node'), '#!/bin/sh\nprintf "caller node\\n"\n');
    chmodSync(join(bin, 'gh'), 0o755);
    chmodSync(join(bin, 'node'), 0o755);
    const run = await runWithRealGh({
      script: 'set -e\ngh --version\nnode',
      env: { PATH: `${bin}${delimiter}${process.env.PATH}` },
      route: () => null,
      gh,
    });
    expect(run.code, run.stderr).toBe(0);
    expect(run.stdout).toContain(realGhVersion(gh));
    expect(run.stdout).toContain('caller node');
    expect(run.requests).toEqual([]);
  });

  it.skipIf(!gh || !realGhOnlyDirectory(gh))(
    'reuses and preserves the installed macOS executable on success and failure',
    async () => {
      const canonical = realpathSync(gh);
      for (const code of [0, 7]) {
        const run = await runWithRealGh({
          script: `command -v gh\ngh --version\nexit ${code}`,
          route: () => null,
          gh,
        });
        expect(run.stdout.split('\n')[0]).toBe(canonical);
        expect(run.code, run.stderr).toBe(code);
        expect(existsSync(canonical)).toBe(true);
        expect(realGhVersion(gh)).toMatch(/^gh version /);
        expect(run.requests).toEqual([]);
      }
    }
  );

  it('proves a permissive fake would have falsely passed #20164', async () => {
    const root = workspace();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    // The kind of stub that let #20164 merge: any argv, canned answers.
    writeFileSync(
      join(bin, 'gh'),
      `#!/usr/bin/env bash
case "$*" in
  *"/zip"*) cat "$FAKE_ZIP" ;;
  *) echo 8 ;;
esac
`
    );
    chmodSync(join(bin, 'gh'), 0o755);
    const zip = join(root, 'receipt.zip');
    writeFileSync(zip, storedZip({ 'release.json': '{"receipt":8}' }));
    const run = await runWithRealGh({
      script: brokenFetch,
      env: env(root, {
        PATH: `${bin}${delimiter}${process.env.PATH}`,
        FAKE_ZIP: zip,
      }),
      route,
      gh,
      allowCallerGhOverride: true,
    });
    expect(run.code).toBe(0);
    expect(run.requests).toEqual([]);
    expect(existsSync(join(root, 'product-lane-release', 'release.json'))).toBe(
      true
    );
  });
});

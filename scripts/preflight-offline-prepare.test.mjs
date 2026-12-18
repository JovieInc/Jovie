import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fixture, lockText } from './preflight-offline-prepare.fixture.mjs';
import { main } from './preflight-offline-prepare.mjs';

test('installs only the exact frozen lock offline without scripts or inherited secrets', t => {
  const f = fixture(t);
  const result = main(f.args, {
    env: {
      PATH: `${f.bin}:${process.env.PATH}`,
      HOME: process.env.HOME,
      COREPACK_HOME: '/existing/corepack-cache',
      DOPPLER_TOKEN: 'must-not-propagate',
      GH_TOKEN: 'must-not-propagate',
      HTTP_PROXY: 'must-not-propagate',
    },
    log: () => {},
  });
  assert.equal(result, 0);
  assert.equal(
    readFileSync(f.receipt, 'utf8').trim(),
    `install --offline --frozen-lockfile --ignore-scripts --store-dir ${f.store}`
  );
  const childEnv = readFileSync(`${f.receipt}.env`, 'utf8');
  assert.doesNotMatch(
    childEnv,
    /DOPPLER_TOKEN|GH_TOKEN|HTTP_PROXY|must-not-propagate/u
  );
  assert.match(childEnv, /COREPACK_ENABLE_NETWORK=0/u);
  assert.match(childEnv, /COREPACK_HOME=\/existing\/corepack-cache/u);
  assert.match(childEnv, /npm_config_ignore_scripts=true/u);
  assert.match(childEnv, /npm_config_offline=true/u);
});

test('refuses an unknown argument before invoking pnpm', t => {
  const f = fixture(t);
  const result = main([...f.args, '--prefer-offline'], {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
});

test('refuses a mismatched candidate lock digest before invoking pnpm', t => {
  const f = fixture(t);
  const args = [...f.args];
  args[args.indexOf('--lock-sha256') + 1] = '0'.repeat(64);
  const result = main(args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
  assert.equal(
    readFileSync(path.join(f.repo, 'pnpm-lock.yaml'), 'utf8'),
    lockText
  );
});

test('allows task-source edits but rejects changed dependency inputs', t => {
  const f = fixture(t);
  writeFileSync(
    path.join(f.repo, 'scripts/source.mjs'),
    'export const value = 2;\n'
  );
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    0
  );

  const other = fixture(t);
  writeFileSync(
    path.join(other.repo, 'package.json'),
    JSON.stringify({ packageManager: 'pnpm@9.15.9', changed: true })
  );
  assert.equal(
    main(other.args, {
      env: { PATH: `${other.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
  assert.equal(existsSync(other.receipt), false);
});

test('refuses executable package-manager input', t => {
  const f = fixture(t, { pnpmfile: true });
  const result = main(f.args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
});

test('refuses unrecognized project npm configuration', t => {
  const f = fixture(t, {
    npmrc: 'registry=https://registry.example.invalid\n',
  });
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
});

test('isolates Git probes and refuses dependency inputs hidden by caller config', t => {
  const f = fixture(t);
  const excluded = path.join(f.temp, 'caller-excludes');
  const missingFsmonitor = path.join(f.temp, 'missing-fsmonitor-command');
  const missingHooks = path.join(f.temp, 'missing-hooks');
  writeFileSync(excluded, 'shadow/package.json\n');
  assert.equal(
    spawnSync('git', ['config', 'extensions.worktreeConfig', 'true'], {
      cwd: f.repo,
    }).status,
    0
  );
  for (const [key, value] of [
    ['core.fsmonitor', missingFsmonitor],
    ['core.hooksPath', missingHooks],
    ['core.excludesFile', excluded],
  ])
    assert.equal(
      spawnSync('git', ['config', '--worktree', key, value], {
        cwd: f.repo,
      }).status,
      0
    );
  mkdirSync(path.join(f.repo, 'shadow'));
  writeFileSync(
    path.join(f.repo, 'shadow/package.json'),
    JSON.stringify({ name: 'hidden-dependency-input' })
  );
  const callerEnv = {
    PATH: `${f.bin}:${process.env.PATH}`,
    HOME: path.join(f.temp, 'caller-home'),
    GIT_CONFIG_GLOBAL: path.join(f.temp, 'caller.gitconfig'),
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'core.fsmonitor',
    GIT_CONFIG_VALUE_0: missingFsmonitor,
    GIT_CONFIG_PARAMETERS: `core.fsmonitor=${missingFsmonitor}`,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: path.join(f.temp, 'caller-objects'),
    GIT_DIR: path.join(f.temp, 'caller-git'),
    GIT_WORK_TREE: path.join(f.temp, 'caller-worktree'),
    GIT_INDEX_FILE: path.join(f.temp, 'caller-index'),
  };
  const gitCalls = [];
  const output = [];
  const result = main(f.args, {
    env: callerEnv,
    runCommand(command, args, options) {
      if (command === 'git')
        gitCalls.push({ args, env: options.env, cwd: options.cwd });
      return spawnSync(command, args, options);
    },
    log: message => output.push(message),
  });
  assert.equal(result, 1);
  assert.match(
    output.join('\n'),
    /Dependency inputs differ from HEAD: shadow\/package\.json/u
  );
  assert.equal(existsSync(f.receipt), false);
  assert.ok(gitCalls.some(({ args }) => args.includes('status')));
  for (const { args, env } of gitCalls) {
    assert.notEqual(env.HOME, callerEnv.HOME);
    assert.equal(env.GIT_CONFIG_GLOBAL, path.join(env.HOME, 'empty.gitconfig'));
    assert.equal(env.GIT_CONFIG_SYSTEM, os.devNull);
    assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
    assert.equal(env.GIT_OPTIONAL_LOCKS, '0');
    assert.equal(env.GIT_NO_LAZY_FETCH, '1');
    assert.equal(env.GIT_DIR, f.gitDir);
    assert.equal(env.GIT_WORK_TREE, f.repo);
    for (const name of [
      'GIT_CONFIG_COUNT',
      'GIT_CONFIG_KEY_0',
      'GIT_CONFIG_VALUE_0',
      'GIT_CONFIG_PARAMETERS',
      'GIT_ALTERNATE_OBJECT_DIRECTORIES',
      'GIT_INDEX_FILE',
    ])
      assert.equal(Object.hasOwn(env, name), false, `${name} must be omitted`);
    if (args[0] === 'config' && args.includes('--file')) continue;
    for (const override of [
      'core.fsmonitor=false',
      `core.hooksPath=${os.devNull}`,
      'core.sshCommand=',
      'core.askPass=',
      'core.pager=cat',
      'credential.helper=',
      `core.excludesFile=${os.devNull}`,
      `core.attributesFile=${os.devNull}`,
      'core.ignoreCase=false',
      'core.sparseCheckout=false',
    ])
      assert.ok(args.includes(override), `${override} must be neutralized`);
  }
});

test('refuses configured external Git filters without executing them', t => {
  const f = fixture(t);
  assert.equal(
    spawnSync('git', ['config', 'extensions.worktreeConfig', 'true'], {
      cwd: f.repo,
    }).status,
    0
  );
  assert.equal(
    spawnSync(
      'git',
      [
        'config',
        '--worktree',
        'filter.synthetic.clean',
        path.join(f.temp, 'missing-filter'),
      ],
      { cwd: f.repo }
    ).status,
    0
  );
  const output = [];
  const result = main(f.args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: message => output.push(message),
  });
  assert.equal(result, 1);
  assert.match(
    output.join('\n'),
    /Unsupported external Git integration.*filter\.synthetic\.clean/u
  );
  assert.equal(existsSync(f.receipt), false);
});

test('supports linked worktrees with enabled but absent worktree config', t => {
  const f = fixture(t);
  const commonDir = path.resolve(
    f.gitDir,
    readFileSync(path.join(f.gitDir, 'commondir'), 'utf8').trim()
  );
  assert.equal(
    spawnSync(
      'git',
      [
        'config',
        '--file',
        path.join(commonDir, 'config'),
        'extensions.worktreeConfig',
        'true',
      ],
      { cwd: f.repo }
    ).status,
    0
  );
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    0
  );
});

test('refuses include and includeIf before any repository probe', t => {
  const f = fixture(t);
  const commonDir = path.resolve(
    f.gitDir,
    readFileSync(path.join(f.gitDir, 'commondir'), 'utf8').trim()
  );
  const commonConfig = path.join(commonDir, 'config');
  const included = path.join(f.temp, 'missing-included.gitconfig');
  for (const key of ['include.path', `includeIf.gitdir:${f.repo}/.git.path`])
    assert.equal(
      spawnSync('git', ['config', '--file', commonConfig, key, included], {
        cwd: f.repo,
      }).status,
      0
    );
  const gitCalls = [];
  const output = [];
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      runCommand(command, args, options) {
        if (command === 'git') gitCalls.push(args);
        return spawnSync(command, args, options);
      },
      log: message => output.push(message),
    }),
    1
  );
  assert.match(
    output.join('\n'),
    /Unsupported Git config includes:.*include\.path.*includeif/u
  );
  assert.equal(
    gitCalls.some(args => args.includes('rev-parse')),
    false
  );
  assert.equal(existsSync(f.receipt), false);
});

test('refuses unapproved repository and extension config', t => {
  const cases = [
    ['core.worktree', 'not-the-candidate'],
    ['core.bare', 'true'],
    ['core.repositoryformatversion', '1'],
    ['extensions.objectFormat', 'sha256'],
  ];
  for (const [key, value] of cases) {
    const f = fixture(t);
    const commonDir = path.resolve(
      f.gitDir,
      readFileSync(path.join(f.gitDir, 'commondir'), 'utf8').trim()
    );
    const configuredValue =
      key === 'core.worktree' ? path.join(f.temp, value) : value;
    assert.equal(
      spawnSync(
        'git',
        [
          'config',
          '--file',
          path.join(commonDir, 'config'),
          key,
          configuredValue,
        ],
        { cwd: f.repo }
      ).status,
      0
    );
    const output = [];
    assert.equal(
      main(f.args, {
        env: { PATH: `${f.bin}:${process.env.PATH}` },
        log: message => output.push(message),
      }),
      1,
      key
    );
    assert.match(
      output.join('\n'),
      /Unsupported local Git config|Only SHA-1 Git repository format|Candidate Git repository must be non-bare/u,
      key
    );
    assert.equal(existsSync(f.receipt), false, key);
  }
});

test('allows only a worktree core.worktree path matching the candidate', t => {
  const configure = (f, value) => {
    const commonDir = path.resolve(
      f.gitDir,
      readFileSync(path.join(f.gitDir, 'commondir'), 'utf8').trim()
    );
    const commonConfig = path.join(commonDir, 'config');
    const worktreeConfig = path.join(f.gitDir, 'config.worktree');
    assert.equal(
      spawnSync(
        'git',
        ['config', '--file', commonConfig, 'extensions.worktreeConfig', 'true'],
        { cwd: f.repo }
      ).status,
      0
    );
    assert.equal(
      spawnSync(
        'git',
        ['config', '--file', worktreeConfig, 'core.worktree', value],
        { cwd: f.repo }
      ).status,
      0
    );
  };
  const accepted = fixture(t);
  configure(accepted, accepted.repo);
  assert.equal(
    main(accepted.args, {
      env: { PATH: `${accepted.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    0
  );
  const refused = fixture(t);
  configure(refused, path.join(refused.temp, 'redirected-worktree'));
  const output = [];
  assert.equal(
    main(refused.args, {
      env: { PATH: `${refused.bin}:${process.env.PATH}` },
      log: message => output.push(message),
    }),
    1
  );
  assert.match(output.join('\n'), /core\.worktree must match --repo/u);
  assert.equal(existsSync(refused.receipt), false);
});

test('does not retry an incomplete offline store through a network-enabled mode', t => {
  const f = fixture(t, { installStatus: 17 });
  const result = main(f.args, {
    env: { PATH: `${f.bin}:${process.env.PATH}` },
    log: () => {},
  });
  assert.equal(result, 1);
  assert.equal(
    readFileSync(f.receipt, 'utf8').trim(),
    `install --offline --frozen-lockfile --ignore-scripts --store-dir ${f.store}`
  );
});

test('refuses a different pinned package-manager version before install', t => {
  const f = fixture(t, { pnpmVersion: '10.0.0' });
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
  assert.equal(existsSync(f.receipt), false);
});

test('refuses an install when the candidate lock copy differs', t => {
  const f = fixture(t);
  writeFileSync(
    path.join(f.bin, 'pnpm'),
    `#!/bin/bash
if [[ "$*" == "--version" ]]; then echo "9.15.9"; exit 0; fi
mkdir -p "$PWD/node_modules/.pnpm"
printf 'different\\n' > "$PWD/node_modules/.pnpm/lock.yaml"
`
  );
  chmodSync(path.join(f.bin, 'pnpm'), 0o755);
  assert.equal(
    main(f.args, {
      env: { PATH: `${f.bin}:${process.env.PATH}` },
      log: () => {},
    }),
    1
  );
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ovieSignals,
  SURFACES_SCHEMA,
  validateSurfaces,
} from './one-surface-per-product.mjs';

const registry = {
  schema: SURFACES_SCHEMA,
  products: {
    ovie: {
      deploy: 'apps/web /app/ov',
      forbiddenRepos: ['JovieInc/ovie'],
      forbiddenTrackedPaths: ['(^|/)Sources/Ovie/', '^apps/ovie-mac/'],
    },
  },
  registryFiles: ['reg.json'],
  apps: {
    'apps/web': { kind: 'shell', ovie: { role: 'deploy' } },
    'apps/x': { kind: 'independent', justification: 'separate product' },
  },
};

const webDeploy = 'apps/web/lib/app-shell/workspaces.ts';
const webDeployText =
  "export const OVIE_APP_SHELL_WORKSPACE = { href: '/app/ov' };";

const files = {
  [webDeploy]: webDeployText,
};

const run = overrides =>
  validateSurfaces({
    registry,
    appDirs: ['apps/web', 'apps/x'],
    trackedFiles: [webDeploy],
    readFile: file => files[file] ?? '{"repo":"JovieInc/Jovie"}',
    ...overrides,
  });

test('clean tree passes', () => assert.deepEqual(run(), []));

test('unregistered app directory fails', () => {
  const p = run({ appDirs: ['apps/web', 'apps/x', 'apps/ovie-mac2'] });
  assert.match(p.join('\n'), /apps\/ovie-mac2 is not registered/);
});

test('independent app needs a justification', () => {
  const r = {
    ...registry,
    apps: { ...registry.apps, 'apps/x': { kind: 'independent' } },
  };
  assert.match(
    validateSurfaces({
      registry: r,
      appDirs: ['apps/web', 'apps/x'],
      trackedFiles: [webDeploy],
      readFile: file => files[file] ?? '',
    }).join('\n'),
    /need a justification/
  );
});

test('native Ovie implementation fails', () => {
  assert.match(
    run({ trackedFiles: [webDeploy, 'x/Sources/Ovie/OvieApp.swift'] }).join(
      '\n'
    ),
    /parallel implementation/
  );
  assert.match(
    run({ trackedFiles: [webDeploy, 'apps/ovie-mac/a'] }).join('\n'),
    /parallel implementation/
  );
});

test('retired repo in a registry fails', () => {
  assert.match(
    run({ readFile: () => 'JovieInc/ovie' }).join('\n'),
    /retired repository/
  );
});

test('stale registration fails', () => {
  assert.match(run({ appDirs: ['apps/web'] }).join('\n'), /no longer exists/);
});

// --- Ovie is checked by behaviour, not by path -----------------------------

const iosWorkspace = 'apps/ios/Jovie/Core/MobileWorkspaceMode.swift';
const iosWorkspaceText = `enum MobileWorkspaceMode: String {
  case jovie = "customer"
  case ovie = "ov"
}`;

const withIos = ovie => ({
  ...registry,
  apps: {
    ...registry.apps,
    'apps/ios': {
      kind: 'independent',
      justification: 'Jovie iOS and JovieMac',
      ...(ovie ? { ovie } : {}),
    },
  },
});

const runIos = (ovie, extraFiles = {}) => {
  const tree = { ...files, [iosWorkspace]: iosWorkspaceText, ...extraFiles };
  return validateSurfaces({
    registry: withIos(ovie),
    appDirs: ['apps/web', 'apps/x', 'apps/ios'],
    trackedFiles: Object.keys(tree),
    readFile: file => tree[file] ?? '',
  });
};

test('a declared native Ovie client passes', () => {
  assert.deepEqual(
    runIos({
      role: 'client',
      loads: 'apps/web /app/ov',
      authorization: 'server: appShell.canAccessOvie',
    }),
    []
  );
});

test('an undeclared native Ovie surface inside an ordinary app directory fails', () => {
  const problems = runIos(undefined).join('\n');
  assert.match(problems, /apps\/ios: renders Ovie/);
  assert.match(problems, /declares no ovie\.role/);
  assert.match(problems, /MobileWorkspaceMode\.swift/);
});

test('a path glob alone cannot see the native Ovie inside an app directory', () => {
  const signals = ovieSignals({
    trackedFiles: [iosWorkspace],
    readFile: () => iosWorkspaceText,
  });
  assert.deepEqual(Object.keys(signals), ['apps/ios']);
  assert.deepEqual(signals['apps/ios'].native, [iosWorkspace]);
});

test('a client role without the deploy or its authorization fails', () => {
  const problems = runIos({ role: 'client' }).join('\n');
  assert.match(problems, /must set ovie\.loads to the one deploy/);
  assert.match(problems, /must name its ovie\.authorization/);
});

test('a client role with no native surface is stale', () => {
  const problems = validateSurfaces({
    registry: withIos({
      role: 'client',
      loads: 'apps/web /app/ov',
      authorization: 'server',
    }),
    appDirs: ['apps/web', 'apps/x', 'apps/ios'],
    trackedFiles: [webDeploy],
    readFile: file => files[file] ?? '',
  }).join('\n');
  assert.match(
    problems,
    /declares ovie\.role "client" but shows no Ovie surface/
  );
});

test('a door that renders Ovie natively must be a client', () => {
  const problems = runIos({ role: 'door' }).join('\n');
  assert.match(problems, /doors only navigate to \/app\/ov/);
});

test('a door that only navigates to the deploy passes', () => {
  const desktop = 'apps/desktop/src/ovie-browser-recovery.ts';
  const problems = validateSurfaces({
    registry: {
      ...registry,
      apps: {
        ...registry.apps,
        'apps/desktop': { kind: 'wrapper', ovie: { role: 'door' } },
      },
    },
    appDirs: ['apps/web', 'apps/x', 'apps/desktop'],
    trackedFiles: [webDeploy, desktop],
    readFile: file =>
      file === desktop ? "const url = '/app/ov/chat';" : (files[file] ?? ''),
  }).join('\n');
  assert.equal(problems, '');
});

test('two apps cannot both declare the deploy role', () => {
  const problems = validateSurfaces({
    registry: {
      ...registry,
      apps: {
        ...registry.apps,
        'apps/x': {
          kind: 'independent',
          justification: 'second deploy',
          ovie: { role: 'deploy' },
        },
      },
    },
    appDirs: ['apps/web', 'apps/x'],
    trackedFiles: [webDeploy],
    readFile: file => files[file] ?? '',
  }).join('\n');
  assert.match(problems, /one Ovie deploy serves \/app\/ov/);
});

test('an unknown Ovie role fails', () => {
  const problems = runIos({ role: 'owner' }).join('\n');
  assert.match(problems, /ovie\.role must be one of deploy, door, client/);
});

test('test and story files do not count as Ovie behaviour', () => {
  const signals = ovieSignals({
    trackedFiles: [
      'apps/web/components/Foo.test.tsx',
      'apps/web/a/Story.stories.tsx',
    ],
    readFile: () => "const path = '/app/ov';",
  });
  assert.deepEqual(signals, {});
});

// A deploy boundary (apps/ovie re-exports the owner's routes) is the same one
// deploy, so it names its owner instead of counting as a second deploy.
const deployFiles = {
  [webDeploy]: webDeployText,
  'apps/ovie/app/(operator)/layout.tsx':
    "redirect('/signin?redirect_url=/app/ov');\nconst pathname = '/app/ov/chat';",
};

const runDeploy = (ovieEntries, appDirs = ['apps/web', 'apps/ovie']) => {
  const apps = {
    'apps/web': { kind: 'shell', ovie: { role: 'deploy' } },
    ...ovieEntries,
  };
  return validateSurfaces({
    registry: { ...registry, apps },
    appDirs,
    trackedFiles: Object.keys(deployFiles),
    readFile: file => deployFiles[file] ?? '',
  }).join('\n');
};

const boundary = overrides => ({
  kind: 'deploy-boundary',
  ovie: { role: 'deploy', ...overrides },
});

test('a deploy boundary that names its owner is the same one deploy', () => {
  assert.equal(
    runDeploy({ 'apps/ovie': boundary({ boundaryOf: 'apps/web' }) }),
    ''
  );
});

test('a deploy boundary must name the deploy owner, not a peer boundary', () => {
  const problems = runDeploy(
    {
      'apps/ovie': boundary({ boundaryOf: 'apps/ovie2' }),
      'apps/ovie2': boundary({ boundaryOf: 'apps/web' }),
    },
    ['apps/web', 'apps/ovie', 'apps/ovie2']
  );
  assert.match(problems, /is not the Ovie deploy owner/);
});

test('two apps cannot both own the deploy', () => {
  const problems = runDeploy({ 'apps/ovie': boundary({}) });
  assert.match(problems, /one Ovie deploy serves \/app\/ov/);
});

test('a deploy boundary must not point at a non-deploy app', () => {
  const problems = runDeploy(
    {
      'apps/ovie': boundary({ boundaryOf: 'apps/desktop' }),
      'apps/desktop': { kind: 'wrapper', ovie: { role: 'door' } },
    },
    ['apps/web', 'apps/ovie', 'apps/desktop']
  );
  assert.match(problems, /is not the Ovie deploy owner/);
});

test('source files without Ovie behaviour create no signal', () => {
  const signals = ovieSignals({
    trackedFiles: ['apps/console/src/index.ts', 'apps/docs/app/page.tsx'],
    readFile: () => 'export const name = "not ovie";',
  });
  assert.deepEqual(signals, {});
});

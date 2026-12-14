import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareAgentIdentityRegistries } from './agent-identity-parity.mjs';

const identity = {
  name: 'Lola',
  kind: 'agent',
  owner: 'summer',
  status: 'unregistered',
  mesh: { registered: false, senderKind: 'lola' },
  sharing: { status: 'dedicated' },
};
const registry = identities => ({
  schema: 'jovie-agent-identity-registry/v1',
  identities,
});

test('compares only public identity fields', () => {
  const privateLola = {
    ...identity,
    credentials: [{ name: 'internal credential' }],
    principals: { provider: 'private principal' },
    mesh: { ...identity.mesh, route: 'internal route' },
  };
  assert.deepEqual(
    compareAgentIdentityRegistries(
      registry({ lola: privateLola }),
      registry({ lola: identity })
    ),
    []
  );
});

test('reports missing identities and changed status, ownership, and mesh binding', () => {
  const changedLola = {
    ...identity,
    status: 'active',
    owner: 'gem',
    mesh: { registered: true, senderKind: 'lola-new' },
  };
  assert.deepEqual(
    compareAgentIdentityRegistries(
      registry({ lola: identity, hermes: identity }),
      registry({ lola: changedLola, hyperagent: identity })
    ),
    [
      'hermes: absent from Jovie projection',
      'hyperagent: absent from Ops',
      'lola: owner differs',
      'lola: status differs',
      'lola: mesh.registered differs',
      'lola: mesh.senderKind differs',
    ]
  );
});

test('rejects empty or malformed registry data', () => {
  assert.deepEqual(compareAgentIdentityRegistries(registry({}), registry({})), [
    'Ops source is missing or invalid',
  ]);
  assert.deepEqual(
    compareAgentIdentityRegistries(
      registry({ lola: identity }),
      registry({ lola: null })
    ),
    ['Jovie projection is missing or invalid']
  );
});

test('CLI exits nonzero without echoing malformed private input', () => {
  const script = fileURLToPath(
    new URL('./agent-identity-parity.mjs', import.meta.url)
  );
  const result = spawnSync(process.execPath, [script, '-'], {
    encoding: 'utf8',
    input: '{"private":"do-not-echo",broken}',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /could not read or parse/);
  assert.doesNotMatch(result.stderr, /do-not-echo/);
});

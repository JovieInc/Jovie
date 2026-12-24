import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  HIDDEN,
  readFirewall,
  readProtection,
  readSettings,
} from './vercel-settings-read.mjs';

const SCRIPT = fileURLToPath(
  new URL('./vercel-settings-read.mjs', import.meta.url)
);
const CANARY = 'made-up-canary';
const JOVIE_ID = 'prj_HPZm5iGtARQ2qef6g2xtjgFIGDVY';
const SUMMER_ID = 'prj_LaVQva346cjp5XfrbAIIQUln7tPH';
const rule = (conditions, extra = {}) => ({
  name: 'Example rule',
  active: true,
  conditionGroup: [{ conditions }],
  action: { mitigate: { action: 'deny' } },
  ...extra,
});
const firstCondition = config => config.rules[0].conditionGroups[0][0];

function runCli(args, stdout, { exit = 0, stderr = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'vercel-settings-'));
  try {
    const bin = join(dir, 'vercel');
    writeFileSync(
      bin,
      `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(stdout)});process.stderr.write(${JSON.stringify(stderr)});process.exitCode=${exit};\n`
    );
    chmodSync(bin, 0o755);
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, VERCEL_BIN: bin },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('vercel settings read', () => {
  it('shows what an agent needs to explain a firewall response', () => {
    const output = readFirewall({
      version: 7,
      firewallEnabled: true,
      rules: [
        rule([
          { type: 'host', op: 'eq', value: 'example.test' },
          { type: 'path', op: 'list', neg: true, value: ['/a', '/b'] },
        ]),
        rule([{ type: 'method', op: 'eq', value: 'POST' }], {
          name: 'Second',
          active: false,
        }),
      ],
      managedRules: { bot_protection: { active: true, action: 'challenge' } },
    });
    const [first, second] = JSON.parse(JSON.stringify(output.rules));
    assert.deepEqual(first, {
      order: 1,
      name: 'Example rule',
      active: true,
      conditionGroups: [
        [
          { type: 'host', op: 'eq', value: 'example.test' },
          { type: 'path', op: 'list', neg: true, value: ['/a', '/b'] },
        ],
      ],
      action: { action: 'deny' },
    });
    assert.deepEqual(
      [second.order, second.name, second.active],
      [2, 'Second', false]
    );
    assert.deepEqual(output.managedRules, {
      bot_protection: { active: true, action: 'challenge' },
      hiddenUnknown: 0,
    });
  });

  for (const type of [
    'header',
    'cookie',
    'query',
    'response_header',
    'user_agent',
    'ip_address',
    'a_type_added_later',
  ]) {
    for (const neg of [false, true]) {
      for (const value of [CANARY, [CANARY, 'other'], { nested: CANARY }]) {
        it(`hides ${type} (neg ${neg}, ${Array.isArray(value) ? 'list' : typeof value})`, () => {
          const output = readFirewall({
            rules: [rule([{ type, op: 'eq', neg, key: CANARY, value }])],
          });
          assert.equal(firstCondition(output).value, HIDDEN);
          assert.equal(firstCondition(output).key, HIDDEN);
          assert.equal(firstCondition(output).neg, neg);
          assert.doesNotMatch(JSON.stringify(output), new RegExp(CANARY));
        });
      }
    }
  }

  it('hides query strings and odd shapes inside otherwise safe values', () => {
    for (const value of [
      `/a?token=${CANARY}`,
      [`/a?token=${CANARY}`],
      { nested: CANARY },
      [{ nested: CANARY }],
    ]) {
      const output = readFirewall({
        rules: [rule([{ type: 'path', op: 'eq', value }])],
      });
      assert.doesNotMatch(JSON.stringify(output), new RegExp(CANARY));
    }
  });

  it('hides every other place in the config that can carry a value', () => {
    const mitigate = {
      action: CANARY,
      actionDuration: CANARY,
      bypassSystem: CANARY,
      logHeaders: [CANARY],
      rateLimit: {
        action: CANARY,
        algo: CANARY,
        limit: CANARY,
        window: CANARY,
        keys: ['ip', CANARY],
      },
      redirect: { location: CANARY, permanent: CANARY },
      addedLater: CANARY,
    };
    const noisy = rule([{ type: CANARY, op: CANARY, value: CANARY }], {
      id: CANARY,
      active: CANARY,
      description: CANARY,
      validationErrors: [CANARY],
      action: { mitigate },
    });
    const config = {
      ownerId: CANARY,
      addedLater: CANARY,
      rules: [noisy],
      conditions: [noisy],
      logHeaders: [CANARY],
      changes: [{ value: CANARY }],
      ips: [{ ip: CANARY, notes: CANARY, action: CANARY }],
      managedRules: { [CANARY]: { active: true }, owasp: { action: CANARY } },
      crs: { [CANARY]: {}, xss: { username: CANARY } },
    };
    for (const rulesets of [[noisy], { [CANARY]: mitigate }]) {
      const output = JSON.stringify(readFirewall({ ...config, rulesets }));
      assert.doesNotMatch(output, new RegExp(CANARY));
    }
  });

  it('counts bypasses without the secrets that key them', () => {
    const output = readProtection({
      id: 'prj_example',
      paused: true,
      ssoProtection: { deploymentType: 'preview' },
      protectionBypass: {
        [CANARY]: { scope: 'automation-bypass', isEnvVar: true, note: CANARY },
      },
      env: [{ key: 'EXAMPLE', value: CANARY }],
      link: { deployHooks: [{ url: CANARY }] },
    });
    assert.equal(output.paused, true);
    assert.deepEqual(output.ssoProtection, { deploymentType: 'preview' });
    assert.deepEqual(output.protectionBypass, [
      { scope: 'automation-bypass', isEnvVar: true, secret: HIDDEN },
    ]);
    assert.doesNotMatch(JSON.stringify(output), new RegExp(CANARY));
  });

  it('keeps only who, what and when from firewall events', () => {
    const output = readSettings('events', 'jovie', () => ({
      events: [
        {
          createdAt: 0,
          type: 'firewall-config-promoted',
          user: { username: 'example' },
          text: CANARY,
          details: [{ label: 'x', value: CANARY }],
          payload: { configChanges: [{ value: CANARY }] },
        },
      ],
    }));
    assert.deepEqual(output, [
      {
        at: '1970-01-01T00:00:00.000Z',
        type: 'firewall-config-promoted',
        by: 'example',
      },
    ]);
  });

  it('reads only the chosen project and hides the same values for both', () => {
    const response = {
      id: 'prj_example',
      rules: [rule([{ type: 'header', op: 'eq', key: 'x', value: CANARY }])],
      events: [{ text: CANARY }],
      protectionBypass: { [CANARY]: { scope: 'automation-bypass' } },
    };
    for (const kind of ['firewall', 'protection', 'events']) {
      const outputs = [];
      for (const [project, id, otherId] of [
        [undefined, JOVIE_ID, SUMMER_ID],
        ['jovie', JOVIE_ID, SUMMER_ID],
        ['summer', SUMMER_ID, JOVIE_ID],
      ]) {
        const paths = [];
        const output = readSettings(kind, project, path => {
          paths.push(path);
          return response;
        });
        assert.equal(paths.length, 1);
        assert.ok(paths[0].includes(id));
        assert.ok(!paths[0].includes(otherId));
        assert.doesNotMatch(JSON.stringify(output), new RegExp(CANARY));
        outputs.push(output);
      }
      assert.deepEqual(outputs[1], outputs[0]);
      assert.deepEqual(outputs[2], outputs[0]);
    }
  });

  it('refuses any other project before reading', () => {
    for (const project of ['prj_made_up', SUMMER_ID, '', 'constructor']) {
      assert.throws(
        () => readSettings('firewall', project, () => assert.fail('read')),
        /Usage: .*\[jovie\|summer\]/
      );
    }
  });

  it('takes the project from the command line', () => {
    const stdout = JSON.stringify({ rules: [] });
    assert.equal(runCli(['firewall', 'summer'], stdout).status, 0);
    const refused = runCli(['firewall', CANARY], stdout);
    assert.equal(refused.status, 1);
    assert.equal(refused.stdout, '');
    assert.match(refused.stderr, /Usage/);
    assert.doesNotMatch(refused.stderr, new RegExp(CANARY));
  });

  it('prints the filtered config from the CLI', () => {
    const result = runCli(
      ['firewall'],
      JSON.stringify({
        rules: [rule([{ type: 'header', op: 'eq', key: 'x', value: CANARY }])],
      }),
      { stderr: CANARY }
    );
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).rules[0].name, 'Example rule');
    assert.doesNotMatch(result.stdout + result.stderr, new RegExp(CANARY));
  });

  for (const { name, stdout, options } of [
    { name: 'unparseable output', stdout: `{"rules": ${CANARY}` },
    {
      name: 'an API error',
      stdout: JSON.stringify({ error: { message: CANARY } }),
    },
    {
      name: 'a failed CLI',
      stdout: CANARY,
      options: { exit: 1, stderr: CANARY },
    },
  ]) {
    it(`reports ${name} without echoing it`, () => {
      const result = runCli(['firewall'], stdout, options);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /hidden/);
      assert.doesNotMatch(result.stderr, new RegExp(CANARY));
    });
  }
});

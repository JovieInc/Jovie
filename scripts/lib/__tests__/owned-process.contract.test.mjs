import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { violations } from '../../owned-process-guard.mjs';
import { spawnOwned, stopOwned, withBrowser } from '../owned-process.mjs';

const HELPER = fileURLToPath(new URL('../owned-process.mjs', import.meta.url));
// A leader that ignores nothing and one grandchild, like pnpm running next.
const TREE = ['-c', 'sleep 300 & echo $! $$; wait'];

const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const gone = pids =>
  expect
    .poll(() => pids.filter(alive), { timeout: 8_000, interval: 50 })
    .toEqual([]);
const pidsFrom = async (stream, ready = '\n') => {
  let out = '';
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    out += chunk;
    if (out.includes(ready)) break;
  }
  const pids = (out.match(/\d+/gu) ?? []).map(Number);
  expect(pids.length).toBe(2);
  expect(pids.every(alive)).toBe(true);
  return pids;
};

/** Run a script that starts the tree, and report the tree's pids. */
async function owner(body) {
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import { spawnOwned } from ${JSON.stringify(HELPER)};
       spawnOwned('/bin/sh', ${JSON.stringify(TREE)}, { stdio: ['ignore', 'inherit', 'ignore'] });
       ${body}
       setTimeout(() => console.log('ready'), 100);`,
    ],
    { stdio: ['pipe', 'pipe', 'ignore'] }
  );
  return { child, pids: await pidsFrom(child.stdout, 'ready') };
}

describe('spawnOwned', () => {
  it('stops the whole tree, not only the process it started', async () => {
    const child = spawnOwned('/bin/sh', TREE);
    const pids = await pidsFrom(child.stdout);
    await stopOwned(child);
    await gone(pids);
    await stopOwned(child); // twice is safe
  });

  it('kills a child that ignores SIGTERM once the grace period ends', async () => {
    const child = spawnOwned('/bin/sh', [
      '-c',
      "trap '' TERM; sleep 300 & echo $! $$; while :; do sleep 1; done",
    ]);
    const pids = await pidsFrom(child.stdout);
    await stopOwned(child, { graceMs: 100 });
    await gone(pids);
  });

  it('stops what a leader leaves behind when it exits by itself', async () => {
    const child = spawnOwned('/bin/sh', [
      '-c',
      'sleep 300 & echo $! $$; sleep 0.3',
    ]);
    await gone(await pidsFrom(child.stdout));
  });

  it.each(/** @type {const} */ (['SIGTERM', 'SIGINT', 'SIGKILL']))(
    'stops the tree when the owning script gets %s',
    async signal => {
      const { child, pids } = await owner('setInterval(() => {}, 1_000);');
      child.kill(signal);
      await gone(pids);
    }
  );

  it('stops the tree when the owning script throws', async () => {
    const { child, pids } = await owner(
      "process.stdin.once('data', () => { throw new Error('crash'); });"
    );
    child.stdin.write('go\n');
    await gone(pids);
  });
});

describe('withBrowser', () => {
  const fake = () => {
    const calls = [];
    const browser = { close: async () => void calls.push('close') };
    return { calls, type: { launch: async () => browser }, browser };
  };

  it('closes the browser after success and after an error', async () => {
    const ok = fake();
    expect(await withBrowser(ok.type, {}, async b => b === ok.browser)).toBe(
      true
    );
    expect(ok.calls).toEqual(['close']);

    const bad = fake();
    await expect(
      withBrowser(bad.type, {}, async () => {
        throw new Error('crash midway');
      })
    ).rejects.toThrow('crash midway');
    expect(bad.calls).toEqual(['close']);
  });

  it('leaves no signal listeners behind', async () => {
    const before = process.listenerCount('SIGTERM');
    await withBrowser(fake().type, {}, async () => {
      expect(process.listenerCount('SIGTERM')).toBe(before + 1);
    });
    expect(process.listenerCount('SIGTERM')).toBe(before);
  });

  it('ends a script on SIGTERM once the browser is closed', async () => {
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { withBrowser } from ${JSON.stringify(HELPER)};
         const browser = { close: async () => console.log('closed') };
         await withBrowser({ launch: async () => browser }, {}, async () => {
           console.log('up');
           await new Promise(resolve => setTimeout(resolve, 60_000));
         });`,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    );
    let out = '';
    child.stdout.on('data', chunk => {
      if (!out) child.kill('SIGTERM');
      out += chunk;
    });
    const [code] = await once(child, 'exit');
    expect({ code, out }).toEqual({ code: 143, out: 'up\nclosed\n' });
  });
});

describe('owned-process-guard', () => {
  const check = (file, text, allowed = { browser: {}, server: {} }) =>
    violations([file], () => text, allowed).map(({ rule }) => rule);

  it('blocks a new script that launches a browser and may not close it', () => {
    const leaky =
      'const browser = await chromium.launch();\nawait browser.close();';
    expect(check('scripts/new.mjs', leaky)).toEqual(['browser']);
    expect(check('apps/web/scripts/new.ts', leaky)).toEqual(['browser']);
    expect(
      check(
        'scripts/new.mjs',
        'const browser = await chromium.launch();\ntry { go(); } finally { await browser.close(); }'
      )
    ).toEqual([]);
    expect(
      check('scripts/new.mjs', 'await withBrowser(chromium, {}, go);')
    ).toEqual([]);
  });

  it('blocks a new script that starts a server it does not own', () => {
    const load = "import { spawn } from 'node:child_process';\n";
    expect(
      check('scripts/new.mjs', `${load}spawn('pnpm', ['exec', 'next', 'dev']);`)
    ).toEqual(['server']);
    expect(
      check('scripts/new.mjs', `${load}spawn(cmd, args, { detached: true });`)
    ).toEqual(['server']);
    expect(
      check('scripts/new.mjs', "spawnOwned('pnpm', ['exec', 'next', 'dev']);")
    ).toEqual([]);
    expect(
      check(
        'scripts/new.mjs',
        "import { spawnSync } from 'node:child_process';\nexport function run(spawn = spawnSync) { return spawn('pnpm', ['test']); }"
      )
    ).toEqual([]);
  });

  it('ignores comments and tests, and holds a listed file at its count', () => {
    expect(check('scripts/a.mjs', '// chromium.launch()')).toEqual([]);
    expect(check('scripts/a.test.mjs', 'chromium.launch()')).toEqual([]);
    const allowed = { browser: { 'scripts/a.mjs': 1 }, server: {} };
    expect(check('scripts/a.mjs', 'chromium.launch();', allowed)).toEqual([]);
    expect(
      check('scripts/a.mjs', 'chromium.launch();firefox.launch();', allowed)
    ).toEqual(['browser']);
  });
});

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const minute = 60_000;

export function advance(previous, ok, now) {
  const failures = ok ? 0 : (previous?.failures ?? 0) + 1;
  const successes = ok ? (previous?.successes ?? 0) + 1 : 0;
  const delay = ok ? Math.min(20, 5 * 2 ** successes) : failures === 1 ? 5 : 20;
  return { failures, successes, next: now + delay * minute };
}

function read(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function tick({ home, now, run, notify }) {
  const tooling = join(home, '.jovie/tooling-health');
  const codex = join(home, '.codex-fast-reset-monitor');
  const path = join(tooling, 'ops-tick.json');
  const state = read(path) ?? {};
  const tasks = {
    tooling: () => {
      const result = run('/bin/zsh', [
        '-c',
        '[ -r "$HOME/.hermes/.env" ] && { set -a; . "$HOME/.hermes/.env"; set +a; }; exec "$1" "$2"',
        'tooling-health',
        process.execPath,
        fileURLToPath(new URL('../tooling-health.mjs', import.meta.url)),
      ]);
      const report = read(join(tooling, 'latest.json'));
      return (
        result.status === 0 &&
        Date.parse(report?.at) >= now &&
        report.status === 'ok'
      );
    },
    codex: () => {
      const result = run('/usr/bin/python3', [join(codex, 'monitor.py')]);
      return result.status === 0;
    },
  };
  if (existsSync(join(tooling, 'disabled'))) delete tasks.tooling;
  if (
    !existsSync(join(codex, 'ops-tick.enabled')) ||
    existsSync(join(codex, 'disabled')) ||
    read(join(codex, 'state.json'))?.mode === 'activation_pending'
  )
    delete tasks.codex;
  for (const [name, probe] of Object.entries(tasks)) {
    const previous = state[name];
    if (previous?.next > now && previous.next <= now + 20 * minute) continue;
    state[name] = advance(previous, probe(), now);
    if (state[name].failures === 2) notify(name);
  }
  writeFileSync(`${path}.tmp`, JSON.stringify(state), { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

if (import.meta.main) {
  tick({
    home: homedir(),
    now: Date.now(),
    run: (command, args) =>
      spawnSync(command, args, { timeout: 110_000, stdio: 'inherit' }),
    notify: name =>
      spawnSync('/usr/bin/osascript', [
        '-e',
        `display notification "${name} failed twice; retry in 20 min" with title "Mac ops tick"`,
      ]),
  });
}

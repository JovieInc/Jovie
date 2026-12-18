import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/**
 * Resolve a GNU coreutils-style `timeout` binary for the fixture's child
 * shells. Prefers the Linux name, then the macOS coreutils name
 * (`gtimeout`, Homebrew does not link `timeout` by default). Returns null on
 * hosts that ship neither (stock macOS), where the fixture stages its own
 * bounded shim instead of failing. Results are cached per process.
 *
 * @param {{env?: Record<string, string|undefined>}} [options]
 * @returns {Promise<string|null>}
 */
let cachedGnuTimeoutBinary;
export async function resolveGnuTimeoutBinary(options = {}) {
  const probeNames = async () => {
    for (const name of ['timeout', 'gtimeout']) {
      try {
        const found = (
          await exec('bash', ['-c', `command -v ${name}`], {
            ...(options.env ? { env: options.env } : {}),
          })
        ).stdout.trim();
        if (found) return found;
      } catch {
        // Not present under this PATH (stock macOS has no BSD or GNU timeout);
        // keep looking for the coreutils name.
      }
    }
    return null;
  };
  // Explicit-env probes (tests pinning per-environment behavior) bypass the
  // process cache so one host resolution cannot leak across environments.
  if (options.env) return probeNames();
  if (cachedGnuTimeoutBinary === undefined) {
    cachedGnuTimeoutBinary = await probeNames();
  }
  return cachedGnuTimeoutBinary;
}

/**
 * Build the fixture `timeout` script staged on the probe PATH. With a backing
 * GNU timeout binary this is a pass-through (optionally accelerated so unit CI
 * does not wait 55s); without one it is a pure-bash shim implementing exactly
 * the subset `.github/scripts/sentry-read-json.sh` and the action steps use:
 * `timeout --signal=TERM --kill-after=Ns DURATION command...`, with GNU exit
 * semantics (124 when the deadline fires). Durations pass through unchanged —
 * no deadline is relaxed.
 *
 * @param {{backing: string|null, accelerate?: boolean}} options
 * @returns {string}
 */
export function buildFixtureTimeoutShim({ backing, accelerate = false }) {
  if (backing) {
    if (!accelerate) {
      return `#!/bin/bash\nexec '${backing}' "$@"\n`;
    }
    return [
      '#!/bin/bash',
      'args=("$@")',
      '[ "$3" = 55s ] || exit 90',
      'args[2]=0.2s',
      `exec '${backing}' "\${args[@]}"`,
      '',
    ].join('\n');
  }
  return `#!/bin/bash
# Fixture-only portable stand-in for GNU coreutils timeout, used when the host
# ships neither timeout nor gtimeout (stock macOS). Covers the exact subset the
# Sentry helper uses. Orphaned watcher sleeps die on their own; the watcher is
# always killed before this shim exits, so it never signals a recycled pid.
signal=TERM
kill_after=1
duration=
while [ "$#" -gt 0 ]; do
  case "$1" in
    --signal=*) signal="\${1#--signal=}"; shift ;;
    --kill-after=*) kill_after="\${1#--kill-after=}"; kill_after="\${kill_after%s}"; shift ;;
    --*) shift ;;
    *) duration="$1"; shift; break ;;
  esac
done
${
  accelerate
    ? '[ "$duration" = 55s ] || exit 90\nduration=0.2'
    : ': # pass the real duration through unchanged'
}
duration="\${duration%s}"
[ -n "$duration" ] || exit 125
"$@" &
child=$!
fired="$(mktemp)"
# The watcher's stdio is detached so a killed watcher's orphaned sleep cannot
# hold the caller's output pipes open after this shim exits.
(
  sleep "$duration"
  echo fired > "$fired"
  kill "-$signal" "$child" 2>/dev/null
  sleep "$kill_after"
  kill -KILL "$child" 2>/dev/null
) </dev/null >/dev/null 2>&1 &
watcher=$!
wait "$child"
status=$?
# The fired marker is written at the deadline, before the signal lands, so
# reading it after the child exits decides the path without racing the
# watcher's grace sleep.
if [ -s "$fired" ]; then
  rm -f "$fired"
  exit 124
fi
rm -f "$fired"
kill -KILL "$watcher" 2>/dev/null
wait "$watcher" 2>/dev/null
exit "$status"
`;
}

/**
 * Stage the fixture `timeout` bin directory used by both probe styles so the
 * sourced helper and action steps resolve a working GNU-timeout on any host
 * (Linux: pass-through; macOS coreutils: gtimeout; stock macOS: bounded
 * pure-bash shim). Returns the backing binary that was found, if any.
 *
 * @param {string} binDir
 * @param {{accelerate?: boolean, gnuTimeoutBinary?: string|null}} [options]
 * @returns {Promise<string|null>}
 */
export async function stageFixtureTimeoutBin(
  binDir,
  { accelerate = false, gnuTimeoutBinary } = {}
) {
  mkdirSync(binDir, { recursive: true });
  const backing =
    gnuTimeoutBinary === undefined
      ? await resolveGnuTimeoutBinary()
      : gnuTimeoutBinary;
  writeFileSync(
    join(binDir, 'timeout'),
    buildFixtureTimeoutShim({ backing, accelerate }),
    { mode: 0o755 }
  );
  return backing;
}

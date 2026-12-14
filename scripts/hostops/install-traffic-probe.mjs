import { execFileSync } from 'node:child_process';
import {
  constants,
  copyFileSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const gate = `term=traffic
search_ok=false; err=""; search_ms=null
if ! printf '%s' "$metrics" | jq -se 'length == 1 and (.[0] | type == "object" and ((has("search") | not) or .search.n > 0))' >/dev/null; then
  metrics='{}'
  err=traffic_unavailable
elif printf '%s' "$metrics" | jq -e '.search.n > 0' >/dev/null; then
  search_ms=$(printf '%s' "$metrics" | jq -r '.search.p95 // "null"')
  if printf '%s' "$metrics" | jq -e '.search.errs < .search.n and (.search.p95 | type == "number")' >/dev/null; then
    search_ok=true
  else
    err=traffic_failed
  fi
elif [ -f "$RUN_DIR/last-synthetic" ] && [ -n "$(find "$RUN_DIR/last-synthetic" -mmin -60)" ]; then
  err=no_search_receipt
else
  touch "$RUN_DIR/last-synthetic" || exit 1
`;

export function migrate(source) {
  const probe = source.indexOf('\nterm=');
  const traffic = source.indexOf("\nmetrics='{}'");
  const verdict = source.indexOf('\nbad=true');
  if (
    probe < 0 ||
    traffic <= probe ||
    verdict <= traffic ||
    !source
      .slice(traffic, verdict)
      .includes(
        "operation in ('query','search') and created_at > now() - interval '1 hour'"
      ) ||
    !source.includes('traffic_1h:$m') ||
    source.includes('last-synthetic')
  )
    throw new Error(
      'Unknown or already migrated query-probe.sh; left untouched'
    );
  return [
    source.slice(0, probe),
    source.slice(traffic, verdict).replace("metrics='{}'", "metrics=''"),
    gate,
    source.slice(probe, traffic),
    'fi',
    source.slice(verdict),
  ].join('\n');
}

if (import.meta.main) {
  const path = join(homedir(), '.gbrain/agent-hooks/query-probe.sh');
  const updated = migrate(readFileSync(path, 'utf8'));
  execFileSync('/bin/bash', ['-n'], {
    input: updated,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  copyFileSync(path, `${path}.before-traffic`, constants.COPYFILE_EXCL);
  writeFileSync(`${path}.new`, updated, { mode: 0o700, flag: 'wx' });
  renameSync(`${path}.new`, path);
}

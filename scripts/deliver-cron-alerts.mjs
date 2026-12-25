// Keep notifications outside the runtime-signature sample cap. A failed or
// deferred intake leaves the transition pending for the next Spend Guard.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

const file = 'log-state.json';
const state = JSON.parse(readFileSync(file, 'utf8'));
for (const [path, job] of Object.entries(state.crons ?? {})) {
  while (job.pending?.length) {
    const [event] = job.pending;
    const recovery = event === 'recovered';
    const receipt = 'cron-intake-result.txt';
    if (existsSync(receipt)) unlinkSync(receipt);
    const name = path === 'monitor' ? 'request history' : path;
    const status = typeof event === 'number' ? `HTTP ${event}` : event;
    const result = spawnSync(
      process.execPath,
      ['scripts/remediation-signal-intake.mjs'],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          REMEDIATION_STATE_FILE: receipt,
          REMEDIATION_FINGERPRINT: `production-cron-${path.split('/').at(-1)}`,
          REMEDIATION_DETAIL: `Production cron ${name} — ${status}`,
          REMEDIATION_CONCLUSION: recovery ? 'success' : 'failure',
        },
      }
    );
    if (
      result.status === 0 &&
      existsSync(receipt) &&
      readFileSync(receipt, 'utf8').trim() === (recovery ? 'green' : 'red')
    ) {
      job.pending.shift();
      writeFileSync(file, JSON.stringify(state));
    } else {
      if (process.env.REMEDIATION_INTAKE_DISABLED !== '1') {
        console.error('::error::Cron alert delivery pending');
        process.exitCode = 1;
      }
      break;
    }
  }
}

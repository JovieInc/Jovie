import path from 'node:path';
import { parkFlagError } from './park-receipt.mjs';
import { applyStackCliFlag } from './pr-open-stack.mjs';

export function parsePrOpenArgv(argv) {
  /** @type {Record<string, any>} */
  const a = { cmd: argv[0], labels: [], base: 'main', repo: process.cwd() };
  for (let i = 1; i < argv.length; i += 1) {
    const f = argv[i];
    const v = () => argv[++i];
    if (f === '--title') a.title = v();
    else if (f === '--base') a.base = v();
    else if (f === '--repo') a.repo = path.resolve(v());
    else if (f === '--summary') a.summary = v();
    else if (f === '--blast-radius-proof') a.blastRadiusProof = v();
    else if (f === '--label') a.labels.push(v());
    else if (f === '--metric') a.metric = v();
    else if (f === '--metric-after') a.metricAfter = v();
    else if (f === '--verify-link') a.verifyLink = v();
    else if (f === '--claim') a.claim = v();
    else if (f === '--area') a.area = v();
    else if (f === '--theme') a.theme = v();
    else if (f === '--per-merge') a.perMerge = true;
    else if (f === '--failing-command') a.failingCommand = v();
    else if (f === '--failing-run') a.failingRun = v();
    else if (f === '--failing-log') a.failingLogPath = v();
    else if (f === '--customer-visible') a.customerVisible = v();
    else if (f === '--body-file') a.bodyFile = v();
    else if (f === '--ready') a.ready = true;
    else if (f === '--auto-merge') a.autoMerge = true;
    else if (f === '--draft') a.draft = true;
    else if (f === '--park') a.park = true;
    else if (f === '--park-reason') a.parkReason = v() ?? '';
    else if (f === '--park-until') a.parkUntil = v() ?? '';
    else if (f === '--park-after') a.parkAfter = v() ?? '';
    else if (f === '--on-green') a.onGreen = true;
    else if (f === '--wait-for-lane') a.waitForLane = true;
    else if (f === '--wip-override') a.wipOverride = v();
    else if (f === '--linear-key') a.linearKey = v() ?? '';
    else if (f === '--dry-run') a.dryRun = true;
    else if (f === '--no-push') a.noPush = true;
    else if (f === '--expected-head') a.expectedHead = v() ?? '';
    else if (f === '--no-repair-reserve') a.noRepairReserve = true;
    else if (f.startsWith('--no-repair-reserve='))
      a.flagError = 'priority: --no-repair-reserve takes no value';
    else if (applyStackCliFlag(f, v, a)) continue;
    else if (!f.startsWith('--')) a.number = f;
  }
  if (a.park && a.waitForLane)
    a.flagError =
      'ship-intent: --park holds a draft until its reason ends; --wait-for-lane ships it when its lane has room. Pass one.';
  a.flagError ??= parkFlagError(a);
  return a;
}

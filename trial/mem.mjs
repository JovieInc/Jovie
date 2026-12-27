// Peak memory (PSS, MB) of every process whose name matches, sampled twice a second until killed.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const [pattern, out] = process.argv.slice(2);
const match = new RegExp(pattern);
let peak = 0, count = 0;
setInterval(() => {
  let kb = 0, n = 0;
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const args = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
      if (!match.test(args[0]) || args[1]?.includes('launcher')) continue;
      kb += Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0);
      n++;
    } catch {}
  }
  if (kb > peak) { peak = kb; count = n; writeFileSync(out, JSON.stringify({ peakMb: Math.round(peak / 1024), processes: count })); }
}, 500);

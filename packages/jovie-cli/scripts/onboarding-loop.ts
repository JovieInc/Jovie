import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { compareWindows, runLoop } from '../src/fixtures/onboarding-loop.js';

const print = (value: unknown) =>
  process.stdout.write(`${JSON.stringify(value)}\n`);
const args = process.argv.slice(2);
if (args.length === 0) {
  const lines = createInterface({ input: process.stdin });
  const timeout = setTimeout(() => lines.close(), 300_000);
  try {
    print(await runLoop(lines, print, Date.now));
  } finally {
    clearTimeout(timeout);
    lines.close();
  }
} else if (args[0] === 'compare' && args.length === 3) {
  const read = (path: string) =>
    readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
  const score = compareWindows(read(args[1]), read(args[2]));
  print(score);
  if (score.regression) process.exitCode = 1;
} else {
  throw new Error(
    'Expected no arguments or compare baseline.jsonl candidate.jsonl'
  );
}

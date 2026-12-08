import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export type DesktopCrashLedgerKind = 'quit' | 'crash' | 'kill';

export interface DesktopCrashLedgerEntry {
  readonly kind: DesktopCrashLedgerKind;
  readonly at: string;
  readonly appEnv: string;
  readonly release: string;
  readonly source: string;
  readonly reason?: string;
  readonly exitCode?: number;
  readonly detail?: string;
}

export function resolveDesktopCrashLedgerPath(
  homedir: () => string = os.homedir
): string {
  return path.join(homedir(), 'Library', 'Logs', 'Jovie', 'crash-ledger.jsonl');
}

export function appendDesktopCrashLedgerEntry(
  entry: DesktopCrashLedgerEntry,
  options: {
    readonly ledgerPath?: string;
    readonly appendFileSync?: typeof fs.appendFileSync;
    readonly mkdirSync?: typeof fs.mkdirSync;
  } = {}
): void {
  const ledgerPath = options.ledgerPath ?? resolveDesktopCrashLedgerPath();
  const appendFileSync = options.appendFileSync ?? fs.appendFileSync;
  const mkdirSync = options.mkdirSync ?? fs.mkdirSync;
  mkdirSync(path.dirname(ledgerPath), { recursive: true });
  appendFileSync(ledgerPath, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
}

export function classifyRendererProcessGoneLedgerKind(
  reason: string
): DesktopCrashLedgerKind {
  return reason === 'killed' || reason === 'abnormal-exit' ? 'kill' : 'crash';
}

export function classifyChildProcessGoneLedgerKind(
  reason: string
): DesktopCrashLedgerKind {
  return reason === 'killed' ? 'kill' : 'crash';
}

#!/usr/bin/env node

/**
 * Drizzle migration preflight for main/production deployments.
 *
 * - Validates environment safety.
 * - Verifies migration list integrity.
 * - Logs the migrations Drizzle will apply, from ledger hashes and timestamps
 *   read under the migration lock (see migration-ledger.ts).
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import path from 'path';
import {
  getCurrentRevision,
  openLockedMigrationSession,
} from './drizzle-migrate';
import {
  buildReceipt,
  describeReceipt,
  type LedgerRow,
  planMigrations,
  publishReceipt,
  readLedger,
} from './migration-ledger';
import { readJournalWithHashes } from './verify-db-migrations';

type JournalEntry = {
  idx: number;
  tag: string;
  when: number;
  breakpoints: boolean;
  version?: string;
};

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

const log = {
  info: (msg: string) => console.log(`${colors.blue}ℹ${colors.reset} ${msg}`),
  success: (msg: string) =>
    console.log(`${colors.green}✓${colors.reset} ${msg}`),
  warning: (msg: string) =>
    console.log(`${colors.yellow}⚠${colors.reset} ${msg}`),
  error: (msg: string) => console.error(`${colors.red}✗${colors.reset} ${msg}`),
  section: (msg: string) =>
    console.log(
      `\n${colors.bright}${colors.cyan}═══ ${msg} ═══${colors.reset}\n`
    ),
};

function validateEnvironment(): void {
  const errors: string[] = [];

  if (!process.env.DATABASE_URL) {
    errors.push('Missing required environment variable: DATABASE_URL');
  } else if (
    !process.env.DATABASE_URL.startsWith('postgres://') &&
    !process.env.DATABASE_URL.startsWith('postgresql://')
  ) {
    errors.push('DATABASE_URL must be a valid PostgreSQL connection string');
  }

  const branch = process.env.GIT_BRANCH;
  if (!branch) {
    errors.push('Missing required environment variable: GIT_BRANCH');
  } else if (branch !== 'main') {
    errors.push(
      `Unsupported GIT_BRANCH "${branch}". Preflight only runs on main branch.`
    );
  }

  // Main branch deploys to production in trunk-based development
  if (branch === 'main' && process.env.ALLOW_PROD_MIGRATIONS !== 'true') {
    errors.push(
      'ALLOW_PROD_MIGRATIONS=true is required for production migrations on main branch.'
    );
  }

  if (errors.length > 0) {
    log.error('Environment validation failed:');
    errors.forEach(err => log.error(`  - ${err}`));
    process.exit(1);
  }
}

function loadJournalEntries(): JournalEntry[] {
  const metaPath = path.join(
    process.cwd(),
    'drizzle',
    'migrations',
    'meta',
    '_journal.json'
  );

  if (!existsSync(metaPath)) {
    log.error(
      'Migration journal not found: drizzle/migrations/meta/_journal.json'
    );
    process.exit(1);
  }

  const journal = JSON.parse(readFileSync(metaPath, 'utf8')) as {
    entries?: JournalEntry[];
  };

  if (!journal.entries || journal.entries.length === 0) {
    log.warning('No migration entries found in the journal.');
    return [];
  }

  return [...journal.entries].sort((a, b) => a.idx - b.idx);
}

function validateMigrationList(entries: JournalEntry[]): void {
  const migrationsDir = path.join(process.cwd(), 'drizzle', 'migrations');
  if (!existsSync(migrationsDir)) {
    log.error('Migration directory not found: drizzle/migrations');
    process.exit(1);
  }

  const sqlFiles = readdirSync(migrationsDir).filter(
    file => file.endsWith('.sql') && file !== 'meta'
  );

  const tagsFromFiles = new Set(
    sqlFiles.map(file => file.replace(/\.sql$/, ''))
  );
  const tagsFromJournal = new Set(entries.map(entry => entry.tag));

  const unregistered = [...tagsFromFiles].filter(
    tag => !tagsFromJournal.has(tag)
  );
  if (unregistered.length > 0) {
    log.error('Unregistered migration files detected:');
    unregistered.forEach(tag => log.error(`  - ${tag}.sql`));
    process.exit(1);
  }

  const missingFiles = entries
    .map(entry => entry.tag)
    .filter(tag => !tagsFromFiles.has(tag));

  if (missingFiles.length > 0) {
    log.error('Journal entries missing migration files:');
    missingFiles.forEach(tag => log.error(`  - ${tag}.sql`));
    process.exit(1);
  }
}

async function runPreflight(): Promise<void> {
  log.section('DB Safety Check (Preflight)');

  validateEnvironment();

  const branch = process.env.GIT_BRANCH!;
  log.info(`Environment: ${colors.bright}${branch}${colors.reset}`);
  log.info(`Database: ${colors.bright}[REDACTED]${colors.reset}`);

  const entries = loadJournalEntries();
  validateMigrationList(entries);

  if (entries.length === 0) {
    log.success('No migrations found. Nothing to apply.');
    return;
  }

  const session = await openLockedMigrationSession();
  let ledger: LedgerRow[];
  try {
    ledger = await readLedger(session.client);
  } finally {
    await session.close();
  }

  const journal = readJournalWithHashes();
  const receipt = buildReceipt({
    phase: 'preflight',
    revision: getCurrentRevision(),
    journal,
    before: ledger,
    plan: planMigrations(journal, ledger),
  });
  const [pending, ...evidence] = describeReceipt(receipt);
  if (receipt.pending.length > 0) {
    log.warning(pending);
  } else if (receipt.skippedNewest.length > 0) {
    log.warning('Drizzle will apply nothing, but the ledger is behind.');
  } else {
    log.success('No pending migrations detected.');
  }
  evidence.forEach(line => log.info(line));
  publishReceipt(receipt);

  log.section('Preflight Complete');
}

if (require.main === module) {
  runPreflight().catch(error => {
    log.error(`Unexpected error: ${error}`);
    process.exit(1);
  });
}

import { defineConfig } from 'drizzle-kit';

const databaseUrl = process.env.DATABASE_URL || '';

// Clean the URL for Neon (remove the +neon part) — Drizzle Kit expects a standard Postgres URL
const url = databaseUrl.replace(/^postgres(ql)?\+neon:\/\//, 'postgres$1://');

export default defineConfig({
  schema: [
    './drizzle/growth-schema.ts',
    './lib/db/schema/activation-pilot.ts',
    './lib/db/schema/approval-queue.ts',
    './lib/db/schema/fleet-runs.ts',
    './lib/db/schema/index.ts',
    './lib/db/schema/jovie-work-records.ts',
    './lib/db/schema/kit-library.ts',
    './lib/db/schema/library-photos.ts',
    './lib/db/schema/library-version-stacks.ts',
    './lib/db/schema/pmf-survey.ts',
    './lib/db/schema/signup-replays.ts',
    './lib/db/schema/track-daily-snapshots.ts',
    './lib/db/schema/work-access.ts',
  ],
  out: './drizzle/migrations',
  dialect: 'postgresql',
  dbCredentials: { url },
  verbose: true,
  strict: true,
});

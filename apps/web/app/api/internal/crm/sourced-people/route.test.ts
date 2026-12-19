// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { NextRequest } from 'next/server';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import type { SourcedPersonInput } from '@/lib/contacts/sourcing';
import {
  KNOWN_MERGES,
  KNOWN_NON_MERGES,
  person,
} from '@/tests/fixtures/contacts/sourcing-dedupe-cases';

const harness = vi.hoisted(() => ({
  database: null as ReturnType<typeof drizzle> | null,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return harness.database;
  },
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

const client = new PGlite();
harness.database = drizzle(client);

const SECRET = 'synthetic-cron-secret';

async function post(
  people: unknown,
  options: { authorization?: string; host?: string } = {}
) {
  const { POST } = await import('./route');
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-forwarded-host': options.host ?? 'jov.ie',
  };
  const authorization =
    'authorization' in options ? options.authorization : `Bearer ${SECRET}`;
  if (authorization) headers.authorization = authorization;
  return POST(
    new NextRequest('https://jov.ie/api/internal/crm/sourced-people', {
      method: 'POST',
      headers,
      body: JSON.stringify({ people }),
    })
  );
}

async function contactCount(): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    'select count(*)::int as n from contacts'
  );
  return rows[0].n;
}

beforeAll(async () => {
  await client.exec(`
    CREATE TABLE contacts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      dedupe_key text NOT NULL,
      display_name text,
      email_normalized text,
      primary_handle text,
      avatar_url text,
      stage text NOT NULL DEFAULT 'suggested',
      stage_entered_at timestamp,
      stage_source text,
      certified_at timestamp,
      certified_by_user_id uuid,
      user_id uuid,
      creator_profile_id uuid,
      lead_id uuid,
      waitlist_entry_id uuid,
      purpose_tags text[] NOT NULL DEFAULT '{}',
      source_tags text[] NOT NULL DEFAULT '{}',
      segment text NOT NULL DEFAULT 'customer',
      provenance jsonb,
      first_seen_at timestamp,
      last_activity_at timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX idx_contacts_dedupe_key_unique ON contacts (dedupe_key);
  `);
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  vi.stubEnv('CRON_SECRET', SECRET);
  await client.exec('TRUNCATE contacts');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('POST /api/internal/crm/sourced-people (JOV-17532)', () => {
  const batch: SourcedPersonInput[] = [
    person({ email: 'ada.vale@example.com', displayName: 'Ada Vale' }),
    person({ handle: '@quill_fern', purposeTags: ['launch'] }),
    person({
      email: 'buyer@example.com',
      purposeTags: ['customer'],
      sourceTags: ['bookface'],
    }),
  ];

  it.each([
    ['no secret', undefined],
    ['a wrong secret', 'Bearer not-the-secret'],
  ])('refuses %s with 401 and writes nothing', async (_, authorization) => {
    const response = await post(batch, { authorization });
    expect(response.status).toBe(401);
    expect(await contactCount()).toBe(0);
  });

  it('refuses an untrusted origin even with the secret', async () => {
    const response = await post(batch, { host: 'evil.vercel.app' });
    expect(response.status).toBe(403);
    expect(await contactCount()).toBe(0);
  });

  it('fails closed when the secret is not configured', async () => {
    vi.stubEnv('CRON_SECRET', '');
    const response = await post(batch, { authorization: 'Bearer anything' });
    expect(response.status).toBe(500);
    expect(await contactCount()).toBe(0);
  });

  it('rejects an empty or oversized batch before any write', async () => {
    expect((await post([])).status).toBe(400);
    const tooMany = Array.from({ length: 501 }, (_, i) =>
      person({ email: `p${i}@example.com` })
    );
    expect((await post(tooMany)).status).toBe(400);
    expect(await contactCount()).toBe(0);
  });

  it('returns aggregate counts only and is idempotent', async () => {
    const first = await post(batch);
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toContain('no-store');
    const firstBody = await first.json();
    expect(firstBody).toEqual({
      contract: 'crm-sourced-people-import/v1',
      inserted: 3,
      merged: 0,
      tagged: 3,
      rejected: 0,
      rejectedByReason: {},
    });
    expect(JSON.stringify(firstBody)).not.toMatch(/example\.com|quill|Ada/);

    const second = await post(batch);
    expect(await second.json()).toMatchObject({
      inserted: 0,
      merged: 3,
      tagged: 3,
      rejected: 0,
    });
    expect(await contactCount()).toBe(3);

    const { rows } = await client.query<{
      dedupe_key: string;
      purpose_tags: string[];
      segment: string;
    }>(
      'select dedupe_key, purpose_tags, segment from contacts order by dedupe_key'
    );
    expect(rows).toEqual([
      {
        dedupe_key: 'email:ada.vale@example.com',
        purpose_tags: ['fundraising'],
        segment: 'network',
      },
      {
        dedupe_key: 'email:buyer@example.com',
        purpose_tags: ['customer'],
        segment: 'customer',
      },
      {
        dedupe_key: 'handle:quill_fern',
        purpose_tags: ['launch'],
        segment: 'network',
      },
    ]);
  });

  it('counts rejections by reason with the same validation as the admin action', async () => {
    const response = await post([
      person({ email: 'ok@example.com' }),
      person({ email: 'a@example.com', purposeTags: [] }),
      person({ email: 'b@example.com', sourceTags: ['linkedin-scrape'] }),
      person({ displayName: 'No Identity' }),
      null,
    ]);
    expect(await response.json()).toMatchObject({
      inserted: 1,
      merged: 0,
      tagged: 1,
      rejected: 4,
      rejectedByReason: {
        invalid_purpose_tags: 1,
        invalid_source_tags: 1,
        missing_identity: 1,
        invalid_field: 1,
      },
    });
    expect(await contactCount()).toBe(1);
  });

  it.each(KNOWN_MERGES)(
    'dedupe eval merges across imports: $name',
    async ({ a, b }) => {
      await post([a]);
      expect(await (await post([b])).json()).toMatchObject({
        inserted: 0,
        merged: 1,
      });
      expect(await contactCount()).toBe(1);
    }
  );

  it.each(KNOWN_NON_MERGES)(
    'dedupe eval keeps apart across imports: $name',
    async ({ a, b }) => {
      await post([a]);
      expect(await (await post([b])).json()).toMatchObject({
        inserted: 1,
        merged: 0,
      });
      expect(await contactCount()).toBe(2);
    }
  );
});

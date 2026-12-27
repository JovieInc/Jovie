import { neon } from '@neondatabase/serverless';
import { formatSpeed } from '../lib/chat/speed-report';
import { ASSISTANTS_FIRST_TOKEN_TARGET_MS } from '../lib/eval/chat-ux-contract';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL required');
  const sql = neon(url);
  const rows = await sql`
    SELECT properties->>'chat_surface' AS surface, key AS metric,
           count(*)::int AS turns,
           percentile_disc(0.5) WITHIN GROUP (ORDER BY value::float8) AS p50,
           percentile_disc(0.95) WITHIN GROUP (ORDER BY value::float8) AS p95
    FROM server_analytics_events CROSS JOIN LATERAL jsonb_each(properties)
    WHERE event_name = 'chat_speed'
      AND occurred_at >= now() - interval '7 days' AND occurred_at <= now()
      AND jsonb_typeof(value) = 'number'
    GROUP BY 1, 2
  `;
  console.log(
    'Chat · last 7 days · median Send to first word target <',
    ASSISTANTS_FIRST_TOKEN_TARGET_MS,
    'ms (advisory)'
  );
  console.table(formatSpeed(rows));
}

main().catch(() => {
  console.error(
    'Chat speed unavailable. Check DATABASE_URL and read access to server_analytics_events.'
  );
  process.exitCode = 1;
});

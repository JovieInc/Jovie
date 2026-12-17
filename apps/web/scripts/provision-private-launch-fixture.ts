import { parseArgs } from 'node:util';
import { provisionPrivateLaunchFixture } from '@/lib/synthetic/provision-private-launch-fixture.server';

async function main() {
  const { values } = parseArgs({
    options: {
      'app-user-id': { type: 'string' },
      'provider-id': { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
  });
  const appUserId = values['app-user-id'];
  const providerId = values['provider-id'];
  if (!appUserId || !providerId) throw new Error();
  console.info(
    await provisionPrivateLaunchFixture({
      appUserId,
      providerId,
      apply: values.apply,
    })
  );
}

main().catch(() => {
  console.error(
    'Private fixture refused. Verify isolated branch admission, exact account and unused handle.'
  );
  process.exitCode = 1;
});

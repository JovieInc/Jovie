// Loaded only in the local Next process and its workers. Keep both import
// styles on the same loopback bridge, including across dev server reloads.
import { createRequire } from 'node:module';
import { neonConfig } from '@neondatabase/serverless';

const require = createRequire(import.meta.url);
const port = Number(process.env.JOVIE_DEV_BRIDGE_PORT);
if (
  process.env.NODE_ENV !== 'development' ||
  process.env.VERCEL !== undefined ||
  process.env.VERCEL_ENV ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535 ||
  new URL(process.env.DATABASE_URL).hostname !== '127.0.0.1'
) {
  throw new Error('Expected disposable local development database');
}
for (const config of [
  neonConfig,
  require('@neondatabase/serverless').neonConfig,
]) {
  config.wsProxy = host => {
    if (host !== '127.0.0.1') throw new Error('Expected loopback Postgres');
    return '127.0.0.1:' + port + '/v2';
  };
  config.useSecureWebSocket = false;
  config.pipelineConnect = false;
}

// Turbopack must use the configured driver rather than bundle a second copy.
export default {
  name: 'jovie-local-postgres',
  modifyConfig(config, { phase }) {
    if (phase !== 'phase-development-server')
      throw new Error('Development only');
    return {
      ...config,
      agentRules: false,
      experimental: { ...config.experimental, agentUpgrade: false },
      serverExternalPackages: [
        ...config.serverExternalPackages,
        '@neondatabase/serverless',
      ],
    };
  },
};

// Loaded explicitly by the isolated journey process; never imported by production.
import { fixtureFetch, startProviderServer } from './provider-server.mjs';

const app = new URL(process.env.NEXT_PUBLIC_APP_URL ?? 'https://invalid.test');
if (
  process.env.NODE_ENV !== 'test' ||
  process.env.E2E_TEST_MODE !== '1' ||
  !['localhost', '127.0.0.1'].includes(app.hostname)
)
  throw new Error('Provider fixtures require an isolated loopback E2E server');

process.env.JOURNEY_PROVIDER_FIXTURES = 'spotify,musicfetch';
process.env.SPOTIFY_CLIENT_ID = '0'.repeat(32);
process.env.SPOTIFY_CLIENT_SECRET = '0'.repeat(32);
process.env.MUSICFETCH_API_TOKEN = 'fixture-only';
const { origin } = await startProviderServer();
globalThis.fetch = fixtureFetch(origin, globalThis.fetch);

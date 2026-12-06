import 'server-only';
import { isAdmin } from '@/lib/admin/roles';
import { getRedis } from '@/lib/redis';
import { getOvieOAuthIssuer, ovieIssuerSecret } from './oauth';
import {
  type OvieOAuthGrantRedis,
  RedisOvieOAuthGrantStore,
} from './oauth-grant-store';

/** Stateful issuer for public grant endpoints; missing Redis fails closed. */
export function getDurableOvieOAuthIssuer(secret = ovieIssuerSecret()) {
  const redis = getRedis() as unknown as OvieOAuthGrantRedis | null;
  return getOvieOAuthIssuer(secret, {
    grantStore: new RedisOvieOAuthGrantStore(redis),
    isCurrentFounder: isAdmin,
  });
}

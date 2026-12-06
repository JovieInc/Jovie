import { NextResponse } from 'next/server';
import {
  checkDbHealth,
  dbCircuitBreaker,
  getDbConfig,
  getPoolMetrics,
} from '@/lib/db';
import { HEALTH_CHECK_CONFIG } from '@/lib/db/config';
import { env } from '@/lib/env-server';
import { captureWarning } from '@/lib/error-tracking';
import {
  canReadHealthDetail,
  HEALTH_DETAIL_HEADERS,
  publicHealthLiveness,
} from '@/lib/health/detail-access';
import { getDeployedBuildInfo } from '@/lib/observability/build-info';
import {
  createRateLimitHeaders,
  getClientIP,
  healthLimiter,
} from '@/lib/rate-limit';
import { createPreviewDatabaseIsolationProof } from '@/lib/startup/database-isolation-proof';
import { validateDatabaseEnvironment } from '@/lib/startup/environment-validator';
import { logger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface HealthDetails {
  databaseUrlOk: boolean;
  databaseUrlValid: boolean;
  previewIsolation?: ReturnType<typeof createPreviewDatabaseIsolationProof>;
  latency?: number;
  error?: string;
  config?: ReturnType<typeof getDbConfig>;
  circuitBreaker?: ReturnType<typeof dbCircuitBreaker.getStats>;
  pool?: ReturnType<typeof getPoolMetrics>;
  validationError?: string;
  checks?: {
    connection: boolean;
    query: boolean;
    transaction: boolean;
    schemaAccess: boolean;
  };
}

interface HealthResponse {
  service: 'db';
  status: 'ok' | 'error';
  ok: boolean;
  timestamp: string;
  details: HealthDetails;
}

export async function GET(request: Request) {
  const databaseUrlOk = Boolean(env.DATABASE_URL);
  const now = new Date().toISOString();

  // Rate limiting check
  const clientIP = getClientIP(request);
  const rateLimitResult = await healthLimiter.limit(clientIP);

  if (!rateLimitResult.success) {
    return NextResponse.json(
      {
        service: 'db',
        status: 'error',
        ok: false,
        timestamp: now,
        details: {
          databaseUrlOk,
          databaseUrlValid: false,
          error: 'Rate limit exceeded',
        },
      },
      {
        status: 429,
        headers: {
          ...HEALTH_CHECK_CONFIG.cacheHeaders,
          ...HEALTH_DETAIL_HEADERS,
          ...createRateLimitHeaders(rateLimitResult),
        },
      }
    );
  }

  const authorized = await canReadHealthDetail(request, '/api/health/db');
  const rateHeaders = createRateLimitHeaders(rateLimitResult);
  const previewIsolation =
    authorized && env.VERCEL_ENV === 'preview'
      ? createPreviewDatabaseIsolationProof(await getDeployedBuildInfo())
      : undefined;

  // Validate database environment
  const dbValidation = validateDatabaseEnvironment();

  if (!databaseUrlOk || !dbValidation.valid) {
    if (!authorized) {
      return publicHealthLiveness(false, rateHeaders);
    }

    const config = getDbConfig();
    const body: HealthResponse = {
      service: 'db',
      status: 'error',
      ok: false,
      timestamp: now,
      details: {
        databaseUrlOk,
        databaseUrlValid: dbValidation.valid,
        ...(previewIsolation ? { previewIsolation } : {}),
        error: databaseUrlOk
          ? 'DATABASE_URL validation failed'
          : 'DATABASE_URL not configured',
        validationError: dbValidation.error,
        config,
        circuitBreaker: dbCircuitBreaker.getStats(),
        pool: getPoolMetrics(),
      },
    };
    logger.warn(
      'DB healthcheck failed: configuration or validation error',
      body.details,
      'health/db'
    );
    return NextResponse.json(body, {
      status: HEALTH_CHECK_CONFIG.statusCodes.unhealthy,
      headers: {
        ...HEALTH_CHECK_CONFIG.cacheHeaders,
        ...HEALTH_DETAIL_HEADERS,
        ...rateHeaders,
      },
    });
  }

  // Connectivity is the liveness signal. Pool, config, and breaker stats
  // stay on the authorized body.
  const healthResult = await checkDbHealth();

  if (!authorized) {
    return publicHealthLiveness(healthResult.healthy, rateHeaders);
  }

  const config = getDbConfig();
  const body: HealthResponse = {
    service: 'db',
    status: healthResult.healthy ? 'ok' : 'error',
    ok: healthResult.healthy,
    timestamp: now,
    details: {
      databaseUrlOk,
      databaseUrlValid: dbValidation.valid,
      ...(previewIsolation ? { previewIsolation } : {}),
      latency: healthResult.latency,
      checks: healthResult.details,
      circuitBreaker: dbCircuitBreaker.getStats(),
      pool: getPoolMetrics(),
      ...(healthResult.error ? { error: healthResult.error } : {}),
      config,
    },
  };

  if (healthResult.healthy) {
    logger.info(
      'DB healthcheck ok',
      {
        latency: healthResult.latency,
      },
      'health/db'
    );
  } else {
    logger.error(
      'DB healthcheck error',
      {
        error: healthResult.error,
        latency: healthResult.latency,
      },
      'health/db'
    );
    void captureWarning('DB health check unhealthy', undefined, {
      service: 'db',
      route: '/api/health/db',
      error: healthResult.error,
      latency: healthResult.latency,
    });
  }

  return NextResponse.json(body, {
    status: healthResult.healthy
      ? HEALTH_CHECK_CONFIG.statusCodes.healthy
      : HEALTH_CHECK_CONFIG.statusCodes.unhealthy,
    headers: {
      ...HEALTH_CHECK_CONFIG.cacheHeaders,
      ...HEALTH_DETAIL_HEADERS,
      ...rateHeaders,
    },
  });
}

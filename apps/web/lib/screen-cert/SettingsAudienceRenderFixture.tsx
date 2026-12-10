'use client';

import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import '@/styles/system-b-app.css';
import { SettingsAdPixelsSection } from '@/features/dashboard/organisms/SettingsAdPixelsSection';
import { queryKeys } from '@/lib/queries/keys';
import type { PixelHealthData } from '@/lib/queries/usePixelHealthQuery';
import type { PixelSettingsData } from '@/lib/queries/usePixelSettingsQuery';

const configuredSettings: PixelSettingsData = {
  pixels: {
    facebookPixelId: '1234567890123456',
    googleMeasurementId: 'G-ABCDE12345',
    tiktokPixelId: null,
    enabled: true,
    facebookEnabled: true,
    googleEnabled: true,
    tiktokEnabled: false,
  },
  hasTokens: {
    facebook: true,
    google: true,
    tiktok: false,
  },
};

const healthyStatus: PixelHealthData = {
  platforms: {
    facebook: {
      status: 'healthy',
      totalSent: 482,
      totalFailed: 0,
      lastSuccessAt: '2026-09-27T00:00:00.000Z',
    },
    google: {
      status: 'healthy',
      totalSent: 310,
      totalFailed: 0,
      lastSuccessAt: '2026-09-27T00:00:00.000Z',
    },
    tiktok: {
      status: 'inactive',
      totalSent: 0,
      totalFailed: 0,
      lastSuccessAt: null,
    },
  },
  aggregate: {
    totalEventsThisWeek: 792,
    overallSuccessRate: 100,
  },
};

function createPixelsFixtureQueryClient(
  settings: PixelSettingsData | null,
  health: PixelHealthData | null
): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: Number.POSITIVE_INFINITY,
      },
    },
  });
  if (settings) {
    const settingsKey = queryKeys.pixels.settings();
    client.setQueryDefaults(settingsKey, {
      queryFn: () => Promise.resolve(settings),
      staleTime: Number.POSITIVE_INFINITY,
    });
    client.setQueryData(settingsKey, settings);
  }
  if (health) {
    const healthKey = queryKeys.pixels.health();
    client.setQueryDefaults(healthKey, {
      queryFn: () => Promise.resolve(health),
      staleTime: Number.POSITIVE_INFINITY,
    });
    client.setQueryData(healthKey, health);
  }
  return client;
}

function PixelsFixtureShell({
  settings,
  health,
  children,
}: {
  readonly settings: PixelSettingsData | null;
  readonly health: PixelHealthData | null;
  readonly children: ReactNode;
}) {
  const [queryClient] = useState(() =>
    createPixelsFixtureQueryClient(settings, health)
  );
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

/**
 * Settings → Audience pixel tracking as the route composes it: populated Pro
 * pixels (no endless skeleton) and a gated free-plan toggle with plan lock
 * spacing (JOV-5459 presentation fixture).
 */
export function SettingsAudienceRenderFixture() {
  return (
    <TooltipProvider>
      <div
        data-testid='settings-audience-render-fixture'
        className='min-h-screen space-y-8 bg-base p-4 text-primary-token'
      >
        <div data-testid='settings-audience-pixels-configured'>
          <PixelsFixtureShell
            settings={configuredSettings}
            health={healthyStatus}
          >
            <SettingsAdPixelsSection isPro />
          </PixelsFixtureShell>
        </div>
        <div data-testid='settings-audience-pixels-gated'>
          <PixelsFixtureShell settings={null} health={null}>
            <SettingsAdPixelsSection isPro={false} />
          </PixelsFixtureShell>
        </div>
      </div>
    </TooltipProvider>
  );
}

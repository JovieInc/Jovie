import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { vi } from 'vitest';
import { ShippingMatrix } from '@/app/app/(shell)/admin/shipping/ShippingMatrix';
import {
  parseShippingCockpitProjection,
  type ShippingCockpitProjection,
} from '@/lib/ovie/shipping-state/client';
import { SHIPPING_STATE_FRESHNESS_MS } from '@/lib/ovie/shipping-state/contract';
import { unknownProjection } from '@/lib/ovie/shipping-state/project';

vi.mock('@jovie/ui', () => ({
  LoadingSkeleton: () => (
    <span data-testid='matrix-skeleton' aria-hidden='true' />
  ),
  Button: ({ children, ...props }: ComponentProps<'button'>) => (
    <button type='button' {...props}>
      {children}
    </button>
  ),
}));

vi.mock('@/components/molecules/ContentSurfaceCard', () => ({
  ContentSurfaceCard: ({
    children,
    surface: _surface,
    ...props
  }: ComponentProps<'section'> & { surface: string }) => (
    <section {...props}>{children}</section>
  ),
}));

vi.mock('@/app/app/(shell)/admin/ops/HudStatusPill', () => ({
  HudStatusPill: ({ label, tone }: { label: string; tone: string }) => (
    <span data-tone={tone}>{label}</span>
  ),
}));

vi.mock('@/features/admin/layout/AdminDetailRail', () => ({
  AdminDetailRail: ({
    ariaLabel,
    children,
    entityHeader,
    isOpen,
    onClose,
  }: {
    ariaLabel: string;
    children: ReactNode;
    entityHeader?: ReactNode;
    isOpen: boolean;
    onClose: () => void;
  }) =>
    isOpen ? (
      <aside aria-label={ariaLabel}>
        {entityHeader}
        {children}
        <button type='button' onClick={onClose}>
          Close details
        </button>
      </aside>
    ) : null,
}));

vi.mock('@/components/molecules/drawer', () => ({
  DrawerPropertyRow: ({
    label,
    value,
  }: {
    label: string;
    value: ReactNode;
  }) => (
    <div>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  ),
  DrawerSection: ({
    children,
    title,
  }: {
    children: ReactNode;
    title: string;
  }) => (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  ),
  EntityHeader: ({
    badge,
    subtitle,
    thumbnail,
    title,
  }: {
    badge?: ReactNode;
    subtitle: string;
    thumbnail: ReactNode;
    title: string;
  }) => (
    <header>
      {thumbnail}
      <h2>{title}</h2>
      <p>{subtitle}</p>
      {badge}
    </header>
  ),
  EntityHeaderThumbnail: ({
    icon,
    name,
  }: {
    icon: ReactNode;
    name: string;
  }) => (
    <span role='img' aria-label={name}>
      {icon}
    </span>
  ),
  EntitySidebarShell: ({
    ariaLabel,
    children,
    entityHeader,
    isOpen,
    onClose,
  }: {
    ariaLabel: string;
    children: ReactNode;
    entityHeader?: ReactNode;
    isOpen: boolean;
    onClose: () => void;
  }) =>
    isOpen ? (
      <aside aria-label={ariaLabel}>
        {entityHeader}
        {children}
        <button type='button' onClick={onClose}>
          Close details
        </button>
      </aside>
    ) : null,
}));

type MatrixFeed = ShippingCockpitProjection['operationalTasks'];
type MatrixTask = MatrixFeed['tasks'][number];
type PullRequest = NonNullable<MatrixTask['pullRequest']>;

export const SHA = 'ee7401f37e0b324e225751f0d97ce229838ac8b4';

export function pullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 101,
    url: 'https://github.com/JovieInc/Jovie/pull/101',
    branch: 'devin/jov-1-matrix',
    agent: 'devin',
    isDraft: false,
    checks: { rollup: 'failure', failing: ['PR Ready', 'biome', 'typecheck'] },
    queuePosition: null,
    queueState: null,
    createdAt: '2026-09-26T00:00:00.000Z',
    ...overrides,
  };
}

export function task(
  number: number,
  overrides: Partial<MatrixTask> = {}
): MatrixTask {
  return {
    id: `linear:JOV-${number}`,
    linearIdentifier: `JOV-${number}`,
    linearUrl: `https://linear.app/jovie/issue/jov-${number}`,
    title: `Matrix task ${number}`,
    workflowState: 'in-review',
    priority: 'none',
    attempt: null,
    retryAt: null,
    sourceRevision: SHA,
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

export function projection(
  tasks: MatrixTask[],
  overrides: Partial<MatrixFeed> = {}
): ShippingCockpitProjection {
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const base = unknownProjection({
    sequence: 1,
    observationTimestamp: timestamp,
    emissionTimestamp: timestamp,
    latencyMs: 10,
    publishing: true,
    lastError: null,
  });
  const candidate = {
    ...base,
    operationalTasks: {
      ...base.operationalTasks,
      syncState: 'fresh',
      lastSyncedAt: timestamp,
      freshnessDeadline: new Date(
        now + SHIPPING_STATE_FRESHNESS_MS
      ).toISOString(),
      tasks,
      ...overrides,
    },
  };
  const parsed = parseShippingCockpitProjection(candidate);
  if (!parsed) throw new Error('invalid shipping matrix fixture');
  return parsed;
}

export function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

export function renderMatrix() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ShippingMatrix />
    </QueryClientProvider>
  );
}

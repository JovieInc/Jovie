import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CapabilityEvidenceRecord } from '@/lib/admin/capability-evidence-model';

vi.mock('@/components/molecules/ContentSurfaceCard', () => ({
  ContentSurfaceCard: ({
    children,
    ...rest
  }: { readonly children: ReactNode } & Record<string, unknown>) => (
    <section {...rest}>{children}</section>
  ),
}));
vi.mock('@/components/molecules/ContentMetricRow', () => ({
  ContentMetricRow: ({
    label,
    value,
  }: {
    readonly label: ReactNode;
    readonly value: ReactNode;
  }) => (
    <div>
      {label}: {value}
    </div>
  ),
}));

const record = (
  overrides: Partial<CapabilityEvidenceRecord> = {}
): CapabilityEvidenceRecord => ({
  capabilityId: 'public-profile-pages',
  subjectId: 'feature.profile.public-profile-pages',
  title: 'Public profile pages',
  goldenPath: 'Fan opens a public artist profile and taps a link.',
  certification: {
    state: 'review_ready',
    readiness: 'ready',
    decisionEvidenceDigest: 'a'.repeat(40),
    sourcePath: 'docs/FEATURE_REGISTRY.md',
  },
  deployment: {
    commitSha: 'b'.repeat(40),
    version: '1.2.3',
    environment: 'production',
    deploymentId: 'dpl_1',
  },
  rollout: { gate: null, configuredPercent: null },
  clientSha: null,
  exposure: {
    measured: true,
    count: 128,
    latestAt: '2026-10-02',
    stale: false,
    windowDays: 7,
    population: 'customers',
    error: null,
  },
  outcome: {
    measured: true,
    count: 41,
    latestAt: '2026-10-02',
    stale: false,
    windowDays: 7,
    population: 'customers',
    error: null,
  },
  generatedAt: '2026-10-02T00:00:00.000Z',
  ...overrides,
});

describe('CapabilityEvidenceMatrix', () => {
  it('shows failed reads without presenting missing observations as zero', async () => {
    const { CapabilityEvidenceMatrix } = await import(
      './CapabilityEvidenceMatrix'
    );
    const original = record();
    render(
      <CapabilityEvidenceMatrix
        record={record({
          certification: null,
          exposure: {
            ...original.exposure,
            measured: false,
            count: null,
            error: 'timeout',
          },
          outcome: {
            ...original.outcome,
            measured: false,
            count: null,
            latestAt: null,
          },
        })}
      />
    );

    const matrix = screen.getByTestId('capability-evidence-matrix');
    expect(matrix).toHaveAttribute('data-stage', 'failure');
    // Unknowns name their source and reason instead of a bare "n/a".
    expect(matrix).not.toHaveTextContent(/n\/a/i);
    expect(matrix).not.toHaveTextContent(/Observed Outcome: 0/);
    expect(
      matrix.querySelector('[data-measured="unknown"][title*="source error"]')
    ).not.toBeNull();
    expect(matrix).toHaveTextContent(/Certified: Unknown\s*Feature registry/);
    expect(matrix).toHaveTextContent(/Observed Outcome: Unknown\s*Analytics/);
    expect(
      screen.getByRole('link', { name: 'Registry source →' })
    ).toHaveAttribute(
      'href',
      'https://github.com/JovieInc/Jovie/blob/main/docs/FEATURE_REGISTRY.md'
    );
    expect(matrix).not.toHaveTextContent('Outcome: customers');
  });

  it('does not certify a stale missing measurement as a zero', async () => {
    const { CapabilityEvidenceMatrix } = await import(
      './CapabilityEvidenceMatrix'
    );
    const exposure = { ...record().exposure, count: null, stale: true };
    render(<CapabilityEvidenceMatrix record={record({ exposure })} />);
    const matrix = screen.getByTestId('capability-evidence-matrix');
    expect(matrix).toHaveTextContent(/Observed Exposure: Unknown/);
    expect(matrix).not.toHaveTextContent(/Observed Exposure: 0/);
  });

  it('preserves stale observations, exact client identity and deployment fallbacks', async () => {
    const { CapabilityEvidenceMatrix } = await import(
      './CapabilityEvidenceMatrix'
    );
    const original = record();
    render(
      <CapabilityEvidenceMatrix
        record={record({
          deployment: {
            ...original.deployment,
            version: null,
            environment: null,
          },
          clientSha: 'c'.repeat(40),
          exposure: {
            ...original.exposure,
            count: 0,
            latestAt: null,
            stale: true,
          },
        })}
      />
    );

    const matrix = screen.getByTestId('capability-evidence-matrix');
    expect(matrix).toHaveAttribute('data-stage', 'stale-client');
    expect(matrix).toHaveTextContent('Deployed Build: bbbbbbb');
    expect(matrix).toHaveTextContent('Running Client: ccccccc');
    expect(matrix).toHaveTextContent(/Observed Exposure: 0 in 7d\s*stale/);
    expect(matrix.querySelector('[data-measured="stale"]')).not.toBeNull();
  });

  it('renders the joined evidence and never claims a client build', async () => {
    const { CapabilityEvidenceMatrix } = await import(
      '@/components/features/admin/CapabilityEvidenceMatrix'
    );
    render(<CapabilityEvidenceMatrix record={record()} />);

    const matrix = screen.getByTestId('capability-evidence-matrix');
    expect(matrix).toHaveAttribute('data-stage', 'healthy');
    expect(matrix).toHaveTextContent('Public profile pages');
    expect(
      screen.queryByRole('link', { name: 'Feature registry →' })
    ).not.toBeInTheDocument();
    expect(matrix).toHaveTextContent('1.2.3 bbbbbbb (production)');
    expect(matrix).toHaveTextContent('128 in 7d');
    expect(matrix).toHaveTextContent('Configured Gate');
    expect(matrix).not.toHaveTextContent(/rollout/i);
    expect(matrix).toHaveTextContent(
      /Running Client: Unknown\s*Client telemetry/
    );
    expect(
      screen.getByRole('link', { name: 'Deployed commit →' })
    ).toHaveAttribute(
      'href',
      `https://github.com/JovieInc/Jovie/commit/${'b'.repeat(40)}`
    );
  });

  it('keeps unobserved states honest', async () => {
    const { CapabilityEvidenceMatrix } = await import(
      '@/components/features/admin/CapabilityEvidenceMatrix'
    );
    render(
      <CapabilityEvidenceMatrix
        record={record({
          deployment: {
            commitSha: null,
            version: null,
            environment: null,
            deploymentId: null,
          },
        })}
      />
    );

    expect(screen.getByTestId('capability-evidence-matrix')).toHaveAttribute(
      'data-stage',
      'merged-only'
    );
    expect(
      screen.queryByRole('link', { name: 'Deployed commit →' })
    ).toBeNull();
  });
});

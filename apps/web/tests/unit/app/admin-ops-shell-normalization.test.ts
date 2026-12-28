import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  composeHudForPresentation,
  HUD_NEED_SECTION_IDS,
  type HudPresentation,
} from '@/lib/hud/compose-hud-bands';

const TEST_DIR = dirname(
  import.meta.url.startsWith('file:')
    ? fileURLToPath(import.meta.url)
    : import.meta.url
);

const OPS_ROUTE_DIR = join(TEST_DIR, '../../../app/app/(shell)/admin/ops');
const OPS_PAGE = join(OPS_ROUTE_DIR, 'page.tsx');
const HUD_PAGE = join(TEST_DIR, '../../../app/hud/page.tsx');
const HUD_SHELL_PAGE = join(
  TEST_DIR,
  '../../../app/app/(shell)/admin/hud/page.tsx'
);
const HUD_DASHBOARD_CLIENT = join(OPS_ROUTE_DIR, 'HudDashboardClient.tsx');
const HUD_STATUS_PILL = join(OPS_ROUTE_DIR, 'HudStatusPill.tsx');
const TIM_ACTION_REQUIRED_SECTION = join(
  TEST_DIR,
  '../../../components/features/admin/TimActionRequiredSection.tsx'
);
const WHAT_SHIPPED = join(
  TEST_DIR,
  '../../../components/features/admin/WhatShipped.tsx'
);

const OPS_COMPONENT_FILES = [
  OPS_PAGE,
  HUD_DASHBOARD_CLIENT,
  HUD_STATUS_PILL,
  WHAT_SHIPPED,
  join(OPS_ROUTE_DIR, 'HudClockClient.tsx'),
] as const;

function readSource(filePath: string): string {
  return readFileSync(filePath, 'utf8');
}

describe('admin ops shell normalization', () => {
  it('keeps Ops inside AdminPage at /app/ov/ops and lands /hud on Home', () => {
    const hud = readSource(HUD_PAGE);
    const ops = readSource(OPS_PAGE);

    expect(hud).toContain('import { AdminPage }');
    expect(hud).toContain('<AdminPage');
    expect(hud).not.toContain('StandaloneProductPage');
    expect(hud).toContain("tokenOk ? 'token' : 'shell'");
    expect(hud).toContain("density={tokenOk ? 'kiosk' : 'shell'}");
    expect(hud).not.toContain('OvieMacHud');
    expect(hud).not.toContain("action='exit'");
    const hudShell = readSource(HUD_SHELL_PAGE);
    expect(hudShell).toContain('redirect(APP_ROUTES.OV)');
    expect(hudShell).not.toContain('<AdminPage');
    expect(ops).toContain("from '@/app/hud/page'");
    expect(ops).toContain("export const dynamic = 'force-dynamic'");
    expect(ops).toContain("export const runtime = 'nodejs'");
    expect(ops).not.toMatch(/export\s*\{[^}]*\bdynamic\b/);
    expect(ops).not.toMatch(/export\s*\{[^}]*\bruntime\b/);
    expect(ops).toContain(
      "import { requireCurrentAdminPageAccess } from '@/lib/admin/page-access';"
    );
    expect(ops).toContain('await requireCurrentAdminPageAccess();');
  });

  it('does not mount developer controls on the HUD (dev toolbar removed)', () => {
    const source = readSource(HUD_PAGE);

    expect(source).not.toContain('OperationalControlPanel');
    expect(source).not.toContain('developer-controls');
  });

  it('does not keep nightly testing agent chrome on the ops redirect', () => {
    const source = readSource(OPS_PAGE);

    expect(source).not.toContain('getNightlyTestingAgentStatus');
    expect(source).not.toContain("data-testid='nightly-testing-agent-status'");
  });

  it('does not reintroduce uppercase tracked SectionEyebrow styling', () => {
    const source = readSource(HUD_DASHBOARD_CLIENT);

    expect(source).not.toContain('SectionEyebrow');
    expect(source).not.toMatch(
      /className=['"][^'"]*(uppercase[^'"]*tracking|tracking[^'"]*uppercase)[^'"]*['"]/
    );
  });

  it('keeps the shared Inbox and health strip without a duplicate shipped feed', () => {
    const hudSource = readSource(HUD_DASHBOARD_CLIENT);
    expect(hudSource).toContain('<OvieInbox />');
    expect(hudSource).toContain('<HudSystemHealthStrip');
    expect(hudSource).not.toContain('WhatShipped');
  });

  it('keeps velocity after the need band and omits the duplicate shipped feed', () => {
    const presentations: readonly HudPresentation[] = [
      'shell',
      'kiosk',
      'token',
    ];
    for (const presentation of presentations) {
      const sections = composeHudForPresentation(presentation);
      const ids = sections.map(section => section.id);
      const lastNeedIndex = Math.max(
        ...HUD_NEED_SECTION_IDS.map(id => ids.indexOf(id))
      );
      expect(ids).not.toContain('what-shipped');
      expect(ids.indexOf('velocity')).toBeGreaterThan(lastNeedIndex);
      expect(ids.indexOf('velocity')).toBeGreaterThan(ids.indexOf('cash-mrr'));
    }

    const hudSource = readSource(HUD_DASHBOARD_CLIENT);
    expect(hudSource).toContain('composeHudForPresentation(presentation)');
    expect(hudSource).not.toMatch(/if \(isShell\) \{/);
    expect(hudSource.indexOf("case 'cash-mrr'")).toBeLessThan(
      hudSource.indexOf("case 'velocity'")
    );
    expect(hudSource.indexOf("case 'factory-health'")).toBeLessThan(
      hudSource.indexOf('<ShippingVelocityChart')
    );
  });

  it('uses the shared shell row frame for what shipped rows', () => {
    const whatShippedSource = readSource(WHAT_SHIPPED);

    expect(whatShippedSource).toContain(
      "import { ShellListRowFrame } from '@/components/organisms/table';"
    );
    expect(whatShippedSource).toContain('<ShellListRowFrame');
  });

  it('normalizes admin ops list rows onto the shared shell row frame', () => {
    const hudSource = readSource(HUD_DASHBOARD_CLIENT);
    const actionSource = readSource(TIM_ACTION_REQUIRED_SECTION);

    expect(hudSource).toContain(
      "import { ShellListRowFrame } from '@/components/organisms/table';"
    );
    expect(actionSource).toContain(
      "import { ShellListRowFrame } from '@/components/organisms/table';"
    );
    expect(hudSource).not.toContain(
      'grid gap-1.5 border-subtle border-b py-2.5 last:border-b-0'
    );
    expect(hudSource).not.toContain(
      'rounded-xl border border-subtle bg-surface-0 px-3 py-2.5'
    );
    expect(actionSource).not.toContain(
      'rounded-xl border border-subtle bg-surface-0 px-3 py-2.5'
    );
  });

  it('uses tokenized motion durations in ops components', () => {
    for (const filePath of OPS_COMPONENT_FILES) {
      const source = readSource(filePath);

      expect(source).not.toMatch(/\bduration-(150|200)\b/);
    }
  });

  it('links Shipping and Fleet back to Home for stuck work', () => {
    for (const page of ['shipping', 'operations']) {
      const source = readSource(
        join(TEST_DIR, `../../../app/app/(shell)/admin/${page}/page.tsx`)
      );
      expect(source).toContain('href={APP_ROUTES.ADMIN_NOW}');
      expect(source).toContain('Stuck work on Home →');
    }
  });

  it('keeps HudStatusPill quiet and non-uppercase', () => {
    const source = readSource(HUD_STATUS_PILL);

    expect(source).not.toContain('uppercase');
    expect(source).not.toMatch(/\btracking-\[/);
    expect(source).toContain('<Badge');
    expect(source).toContain('data-status-tone');
  });
});

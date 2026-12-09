import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_LEGACY_REDIRECT_MAP,
  ADMIN_NAV_REGISTRY,
  ADMIN_WORKSPACE_TABS,
} from '@/constants/admin-navigation';
import { APP_ROUTES } from '@/constants/routes';

const ADMIN_PAGES_ROOT = resolve(process.cwd(), 'app/app/(shell)/admin');

function collectAdminPageFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      files.push(...collectAdminPageFiles(fullPath));
      continue;
    }
    if (entry === 'page.tsx') {
      files.push(fullPath);
    }
  }
  return files;
}

function routePathFromPageFile(filePath: string): string {
  const relativePath = relative(ADMIN_PAGES_ROOT, filePath);
  const segments = relativePath
    .split('/')
    .filter(segment => segment !== 'page.tsx');
  const normalized = segments.map(segment => {
    if (segment.startsWith('[') && segment.endsWith(']')) {
      return `:${segment.slice(1, -1)}`;
    }
    return segment;
  });
  const suffix = normalized.length > 0 ? `/${normalized.join('/')}` : '';
  return `${APP_ROUTES.ADMIN}${suffix}`;
}

const registryHrefs = new Set<string>(
  [
    ...ADMIN_NAV_REGISTRY.map(item => item.href),
    ...Object.values(ADMIN_WORKSPACE_TABS).flatMap(tabs =>
      tabs.map(tab => tab.href)
    ),
    ...Object.keys(ADMIN_LEGACY_REDIRECT_MAP),
    // Survivor utilities outside the sidebar registry (JOV-16977 KEEP list).
    APP_ROUTES.ADMIN_FEATURE_REGISTRY,
    APP_ROUTES.ADMIN_CHAT_PLAYGROUND,
    APP_ROUTES.ADMIN_ALGORITHM_HEALTH,
    APP_ROUTES.ADMIN_VISIBILITY_AUDIT,
    APP_ROUTES.ADMIN_GROWTH_YC_METRICS,
    APP_ROUTES.ADMIN_SCREENSHOTS,
    APP_ROUTES.ADMIN_DESIGN_REVIEW,
    APP_ROUTES.ADMIN_INVESTORS,
    APP_ROUTES.ADMIN_INVESTORS_LINKS,
    APP_ROUTES.ADMIN_INVESTOR_UPDATES,
    APP_ROUTES.ADMIN_INVESTORS_SETTINGS,
    `${APP_ROUTES.ADMIN}/integrations`,
    APP_ROUTES.ADMIN_LISTS,
    `${APP_ROUTES.ADMIN_LISTS}/:id`,
    `${APP_ROUTES.ADMIN_LISTS}/views/:viewId`,
    APP_ROUTES.ADMIN_AGENT_RUN_DETAIL.replace('[id]', ':id'),
    `${APP_ROUTES.ADMIN}/wiki`,
    `${APP_ROUTES.ADMIN}/wiki/:slug`,
  ].filter(
    (href): href is string => typeof href === 'string' && href.length > 0
  )
);

function isRegistryCovered(pathname: string, source: string): boolean {
  if (/\bredirect\s*\(/.test(source)) {
    return true;
  }
  if (registryHrefs.has(pathname)) {
    return true;
  }
  for (const href of registryHrefs) {
    if (!href.includes(':')) continue;
    const prefix = href.split('/:')[0];
    if (pathname.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

describe('admin page registry guard (JOV-16977)', () => {
  it('keeps every admin route in the nav registry, a workspace tab, or a redirect', () => {
    expect(existsSync(ADMIN_PAGES_ROOT)).toBe(true);
    const offenders: string[] = [];
    for (const file of collectAdminPageFiles(ADMIN_PAGES_ROOT)) {
      const source = readFileSync(file, 'utf8');
      const pathname = routePathFromPageFile(file);
      if (!isRegistryCovered(pathname, source)) {
        offenders.push(pathname);
      }
    }
    expect(offenders).toEqual([]);
  });
});

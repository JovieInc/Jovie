import { globSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIDEBAR_MODES } from '@/tests/helpers/sidebar-modes';

describe('App sidebar', () => {
  it('declares exactly one mode for every file-system route', () => {
    const routes = globSync('app/app/**/page.{tsx,ts,jsx,js}').map(file =>
      file
        .replaceAll('\\', '/')
        .replace(/^app\//, '')
        .replaceAll(/\/\([^)]+\)/g, '')
        .replace(/\/page\.[jt]sx?$/, '')
    );
    expect(Object.keys(SIDEBAR_MODES).sort()).toEqual(routes.sort());
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { buildWorkspaceMenu } from './account-menu-workspace';

describe('account Workspace submenu', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is unavailable when the viewer has one workspace', () => {
    expect(buildWorkspaceMenu('customer', false)).toBeUndefined();
  });

  it.each([
    ['customer', 'ov', APP_ROUTES.OV],
    ['ov', 'customer', APP_ROUTES.DASHBOARD],
  ])(
    'shows %s as selected and loads the other server shell',
    (current, next, href) => {
      const assign = vi.fn();
      vi.stubGlobal('location', { assign });
      const choice = buildWorkspaceMenu(current, true)?.items[0];
      if (choice?.type !== 'radio')
        throw new Error('Expected a workspace radio group');
      expect(choice.value).toBe(current);
      expect(choice.items.map(item => item.label)).toEqual(['Jovie', 'OV']);
      choice.onValueChange(current);
      expect(assign).not.toHaveBeenCalled();
      choice.onValueChange(next);
      expect(assign).toHaveBeenCalledWith(href);
    }
  );
});

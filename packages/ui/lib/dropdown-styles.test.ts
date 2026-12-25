import { describe, expect, it } from 'vitest';

import {
  CONTEXT_MAX_HEIGHT,
  CONTEXT_TRANSFORM_ORIGIN,
  contextMenuContentClasses,
  DROPDOWN_CONTENT_BASE,
  DROPDOWN_MAX_HEIGHT,
  DROPDOWN_SHADOW,
  DROPDOWN_SLIDE_ANIMATIONS,
  DROPDOWN_TRANSFORM_ORIGIN,
  DROPDOWN_TRANSITIONS,
  dropdownMenuContentClasses,
  MENU_CHECK_SLOT,
  MENU_ICON_TRIGGER_BASE,
  MENU_ITEM_BASE,
  MENU_ITEM_DESTRUCTIVE,
  MENU_LABEL_BASE,
  MENU_SEARCH_CLEAR_BUTTON_BASE,
  MENU_SEARCH_ICON_BASE,
  MENU_SEARCH_INPUT_BASE,
  MENU_SEPARATOR_BASE,
  MENU_SHORTCUT_BASE,
  MENU_TRAILING_SLOT_BASE,
  OVERLAY_COLLISION_PADDING,
  OVERLAY_CONTENT_RADIUS,
  OVERLAY_ITEM_FOCUS,
  OVERLAY_SIDE_OFFSET,
  OVERLAY_SURFACE_BASE,
  POPOVER_TRANSFORM_ORIGIN,
  popoverContentClasses,
  SELECT_MAX_HEIGHT,
  SELECT_TRANSFORM_ORIGIN,
  SELECT_TRIGGER_BASE,
  searchableSubMenuContentClasses,
  selectContentClasses,
  subMenuContentClasses,
  submenuViewportFitStyle,
} from './dropdown-styles';

describe('dropdown-styles', () => {
  describe('animation constants', () => {
    it('DROPDOWN_TRANSITIONS contains open/close animations', () => {
      expect(DROPDOWN_TRANSITIONS).toContain('data-[state=open]:animate-in');
      expect(DROPDOWN_TRANSITIONS).toContain('data-[state=closed]:animate-out');
      expect(DROPDOWN_TRANSITIONS).toContain('fade-in-0');
      expect(DROPDOWN_TRANSITIONS).not.toContain('zoom');
      expect(DROPDOWN_TRANSITIONS).not.toContain('slide');
    });

    it('DROPDOWN_SLIDE_ANIMATIONS remains disabled for opacity-only motion', () => {
      expect(DROPDOWN_SLIDE_ANIMATIONS).toBe('');
    });
  });

  describe('content base styles', () => {
    it('shares one trigger gap and viewport collision contract', () => {
      expect(OVERLAY_SIDE_OFFSET).toBe(4);
      expect(OVERLAY_COLLISION_PADDING).toBe(8);
    });

    it('DROPDOWN_CONTENT_BASE includes z-index, border, and background', () => {
      expect(DROPDOWN_CONTENT_BASE).toContain('z-popover');
      expect(DROPDOWN_CONTENT_BASE).toContain('border');
      expect(DROPDOWN_CONTENT_BASE).toContain('bg-surface-elevated');
      expect(DROPDOWN_CONTENT_BASE).toContain(OVERLAY_CONTENT_RADIUS);
    });

    it('fits submenus into the space Radix reports on their side', () => {
      expect(submenuViewportFitStyle('dropdown-menu')).toEqual({
        maxWidth: 'var(--radix-dropdown-menu-content-available-width)',
        minWidth:
          'min(12rem, var(--radix-dropdown-menu-content-available-width))',
      });
      expect(submenuViewportFitStyle('context-menu').maxWidth).toBe(
        'var(--radix-context-menu-content-available-width)'
      );
    });

    it('shares the tokenized overlay surface and rounded rectangle contract', () => {
      expect(OVERLAY_SURFACE_BASE).toContain('border-default');
      expect(OVERLAY_SURFACE_BASE).toContain('bg-surface-elevated');
      expect(OVERLAY_SURFACE_BASE).toContain('shadow-popover');
      expect(OVERLAY_CONTENT_RADIUS).toBe(
        'rounded-(--system-b-radius-overlay)'
      );
      expect(DROPDOWN_CONTENT_BASE).toContain(OVERLAY_SURFACE_BASE);
    });

    it('disables overlay entry and exit motion when reduced motion is requested', () => {
      expect(DROPDOWN_TRANSITIONS).toContain('motion-reduce:animate-none');
      expect(DROPDOWN_TRANSITIONS).toContain(
        'motion-reduce:data-[state=closed]:animate-none'
      );
    });

    it('default base uses default border token and p-1 padding', () => {
      expect(DROPDOWN_CONTENT_BASE).toContain('border-default');
      expect(DROPDOWN_CONTENT_BASE.split(/\s+/)).toContain('p-1');
    });
  });

  describe('composed content classes', () => {
    it('dropdownMenuContentClasses includes all constituent parts', () => {
      expect(dropdownMenuContentClasses).toContain(DROPDOWN_CONTENT_BASE);
      expect(dropdownMenuContentClasses).toContain(DROPDOWN_MAX_HEIGHT);
      expect(dropdownMenuContentClasses).toContain(DROPDOWN_SHADOW);
      expect(dropdownMenuContentClasses).toContain(DROPDOWN_TRANSITIONS);
      expect(dropdownMenuContentClasses).toContain(DROPDOWN_SLIDE_ANIMATIONS);
      expect(dropdownMenuContentClasses).toContain(DROPDOWN_TRANSFORM_ORIGIN);
    });

    it('contextMenuContentClasses uses context-specific transform origin', () => {
      expect(contextMenuContentClasses).toContain(CONTEXT_TRANSFORM_ORIGIN);
      expect(contextMenuContentClasses).toContain(CONTEXT_MAX_HEIGHT);
      expect(contextMenuContentClasses).not.toContain(
        DROPDOWN_TRANSFORM_ORIGIN
      );
    });

    it('popoverContentClasses uses popover transform origin without transform motion', () => {
      expect(popoverContentClasses).toContain(POPOVER_TRANSFORM_ORIGIN);
      expect(popoverContentClasses).not.toContain('zoom');
      expect(popoverContentClasses).not.toContain('slide-in');
    });

    it('selectContentClasses uses select-specific transform origin', () => {
      expect(selectContentClasses).toContain(SELECT_TRANSFORM_ORIGIN);
      expect(selectContentClasses).toContain(SELECT_MAX_HEIGHT);
      expect(selectContentClasses).toContain('relative');
    });

    it('subMenuContentClasses includes overflow constraints for deep nesting', () => {
      expect(subMenuContentClasses).toContain('max-h');
      expect(subMenuContentClasses).toContain('overflow-y-auto');
      expect(subMenuContentClasses).toContain(DROPDOWN_CONTENT_BASE);
      expect(subMenuContentClasses).toContain(DROPDOWN_SHADOW);
    });

    it('searchableSubMenuContentClasses uses fixed content sizing without local arbitrary values', () => {
      expect(searchableSubMenuContentClasses).toContain('min-w-72');
      expect(searchableSubMenuContentClasses).toContain('max-w-xs');
      expect(searchableSubMenuContentClasses).toContain('max-h-96');
      expect(searchableSubMenuContentClasses).toContain(DROPDOWN_CONTENT_BASE);
    });
  });

  describe('menu item styles', () => {
    it('MENU_ITEM_BASE includes default sizing', () => {
      expect(MENU_ITEM_BASE).toContain('text-xs');
      expect(MENU_ITEM_BASE).toContain('leading-5');
      expect(MENU_ITEM_BASE).toContain('font-normal');
      expect(MENU_ITEM_BASE).toContain('py-1.5');
      expect(MENU_ITEM_BASE).toContain('gap-2');
      expect(MENU_ITEM_BASE).toContain('hover:bg-surface-hover');
    });

    it('only highlights hover and keyboard focus, independent of selection', () => {
      expect(OVERLAY_ITEM_FOCUS).toContain('focus-visible:bg-surface-hover');
      expect(MENU_ITEM_BASE).toContain(OVERLAY_ITEM_FOCUS);
      expect(MENU_ITEM_BASE).toContain('data-[highlighted]:bg-surface-hover');
      expect(MENU_ITEM_BASE).toContain('data-[disabled]:opacity-50');
      expect(MENU_ITEM_BASE).not.toMatch(
        /(?:checked|selected)[^ ]*:(?:bg-|font-)|ring-[1-9]/
      );
      for (const state of ['hover', 'focus-visible', 'data-[highlighted]']) {
        expect(MENU_ITEM_BASE).toContain(`${state}:text-primary-token`);
        expect(MENU_ITEM_BASE).toContain(`${state}:[&_svg]:text-primary-token`);
      }
      for (const state of [
        'data-[state=checked]',
        'data-selected',
        'aria-selected',
      ]) {
        expect(MENU_ITEM_BASE).toContain(`${state}:text-primary-token`);
      }
      expect(MENU_CHECK_SLOT).toContain('ms-auto');
      expect(MENU_CHECK_SLOT).toContain('[&_svg]:text-primary-token!');
      expect(MENU_CHECK_SLOT).not.toContain('text-white');
      expect(MENU_ITEM_DESTRUCTIVE).toContain('text-error');
      expect(MENU_ITEM_DESTRUCTIVE).not.toContain('bg-');
    });
  });

  describe('label, separator, and shortcut styles', () => {
    it('MENU_LABEL_BASE uses label typography tokens', () => {
      expect(MENU_LABEL_BASE).toContain('text-xs');
      expect(MENU_LABEL_BASE).toContain('font-normal');
    });

    it('MENU_SEPARATOR_BASE paints a 1px fill', () => {
      expect(MENU_SEPARATOR_BASE).toContain('h-px');
      expect(MENU_SEPARATOR_BASE).toContain('my-1');
      expect(MENU_SEPARATOR_BASE).toContain('border-0');
      expect(MENU_SEPARATOR_BASE).toContain(
        'from-transparent via-(--color-border-default) to-transparent'
      );
      expect(MENU_SEPARATOR_BASE).not.toContain('border-t');
    });

    it('MENU_SHORTCUT_BASE and MENU_TRAILING_SLOT_BASE push to the end edge', () => {
      expect(MENU_SHORTCUT_BASE).toContain('ms-auto');
      expect(MENU_TRAILING_SLOT_BASE).toContain('ms-auto');
      expect(`${MENU_SHORTCUT_BASE} ${MENU_TRAILING_SLOT_BASE}`).not.toContain(
        'ml-auto'
      );
    });
  });

  describe('trigger styles', () => {
    it('SELECT_TRIGGER_BASE includes border and focus styles', () => {
      expect(SELECT_TRIGGER_BASE).toContain('border');
      expect(SELECT_TRIGGER_BASE).toContain('focus-visible:border-focus');
      expect(SELECT_TRIGGER_BASE).toContain('focus-visible:ring-focus');
      expect(SELECT_TRIGGER_BASE).toContain('disabled:opacity-50');
    });

    it('MENU_ICON_TRIGGER_BASE uses tokenized focus and hover styles', () => {
      expect(MENU_ICON_TRIGGER_BASE).toContain('hover:bg-surface-1');
      expect(MENU_ICON_TRIGGER_BASE).toContain('focus-visible:ring-focus');
    });
  });

  describe('search styles', () => {
    it('MENU_SEARCH_INPUT_BASE includes shared search field sizing', () => {
      expect(MENU_SEARCH_INPUT_BASE).toContain('h-8');
      expect(MENU_SEARCH_INPUT_BASE).toContain('border-0');
    });

    it('search icon and clear button avoid transform-based centering', () => {
      expect(MENU_SEARCH_ICON_BASE).toContain('inset-y-0');
      expect(MENU_SEARCH_ICON_BASE).not.toContain('translate');
      expect(MENU_SEARCH_CLEAR_BUTTON_BASE).toContain('inset-y-0');
      expect(MENU_SEARCH_CLEAR_BUTTON_BASE).not.toContain('translate');
    });
  });

  it('keeps the inset on the surface alone', () => {
    expect(
      selectContentClasses.split(/\s+/).filter(token => token.startsWith('p-'))
    ).toEqual(['p-1']);
  });

  describe('all exports are non-empty strings', () => {
    const exports = {
      DROPDOWN_TRANSITIONS,
      DROPDOWN_SLIDE_ANIMATIONS,
      DROPDOWN_CONTENT_BASE,
      DROPDOWN_SHADOW,
      DROPDOWN_TRANSFORM_ORIGIN,
      CONTEXT_TRANSFORM_ORIGIN,
      SELECT_TRANSFORM_ORIGIN,
      POPOVER_TRANSFORM_ORIGIN,
      DROPDOWN_MAX_HEIGHT,
      CONTEXT_MAX_HEIGHT,
      SELECT_MAX_HEIGHT,
      MENU_ITEM_BASE,
      MENU_ITEM_DESTRUCTIVE,
      MENU_SEARCH_ICON_BASE,
      MENU_SEARCH_INPUT_BASE,
      MENU_SEARCH_CLEAR_BUTTON_BASE,
      MENU_ICON_TRIGGER_BASE,
      MENU_LABEL_BASE,
      MENU_SEPARATOR_BASE,
      MENU_SHORTCUT_BASE,
      SELECT_TRIGGER_BASE,
      dropdownMenuContentClasses,
      contextMenuContentClasses,
      popoverContentClasses,
      selectContentClasses,
      subMenuContentClasses,
      searchableSubMenuContentClasses,
    };

    for (const [name, value] of Object.entries(exports)) {
      it(`${name} is a non-empty string`, () => {
        expect(typeof value).toBe('string');
        // These exports are intentionally empty compatibility hooks.
        if (
          name !== 'DROPDOWN_SHADOW' &&
          name !== 'DROPDOWN_SLIDE_ANIMATIONS'
        ) {
          expect(value.length).toBeGreaterThan(0);
        }
      });
    }
  });
});

import type { Page } from '@playwright/test';
import type { RouteDomFinding } from './route-dom-detector';

/**
 * A framed field-and-submit bar may leave at most this much empty space
 * between its padding edge and its first or last visible control: the larger
 * of the floor and this share of the bar's content width.
 */
export const CONTROL_GROUP_DEAD_SPACE_MIN_PX = 24;
export const CONTROL_GROUP_DEAD_SPACE_MAX_SHARE = 0.12;
/** A framed text field and its submit button may differ this much in height. */
export const CONTROL_GROUP_HEIGHT_TOLERANCE_PX = 2;
/** Wider than this is a toolbar or a page row, not one field-and-submit bar. */
export const CONTROL_GROUP_MAX_WIDTH_PX = 720;

/**
 * Control-group misfit: a text field and its submit button sharing one framed
 * bar (a filled, bordered or shadowed flex row, at most 720px wide) where the
 * controls do not fill the bar or do not share one height. Added after the
 * 2026-11-28 homepage claim bar shipped with its left third empty and a field
 * taller than its button: an empty hidden-input wrapper took half the flex
 * row. Both are geometry a screenshot shows and a pixel diff at 8% tolerance
 * does not. Opt out with data-dom-certification="ignore". Product mockups
 * (aria-hidden, role="img", inert) are pictures, not controls, and are skipped.
 */
export async function inspectControlGroups(
  page: Page
): Promise<RouteDomFinding[]> {
  return page.evaluate(
    limits => {
      const findings: RouteDomFinding[] = [];
      const round = (value: number): number => Math.round(value);
      const describe = (element: Element): string => {
        const testId = element.getAttribute('data-testid');
        const tag = element.tagName.toLowerCase();
        if (testId) return `${tag}[data-testid="${testId}"]`;
        if (element.id) return `${tag}#${element.id}`;
        const name = element.getAttribute('name');
        return name ? `${tag}[name="${name}"]` : tag;
      };
      const shown = (element: Element): boolean => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return (
          rect.width > 1 &&
          rect.height > 1 &&
          style.visibility !== 'hidden' &&
          style.display !== 'none' &&
          Number.parseFloat(style.opacity || '1') > 0
        );
      };
      const painted = (color: string): boolean =>
        color !== 'transparent' &&
        !/^rgba\([^)]*,\s*0\)$/.test(color) &&
        !/\/\s*0%?\)$/.test(color);
      const framed = (style: CSSStyleDeclaration): boolean =>
        painted(style.backgroundColor) ||
        style.backgroundImage !== 'none' ||
        style.boxShadow !== 'none' ||
        (Number.parseFloat(style.borderTopWidth) > 0 &&
          painted(style.borderTopColor));
      const textTypes = new Set(['', 'text', 'email', 'search', 'url', 'tel']);
      const fields = Array.from(document.querySelectorAll('input')).filter(
        input =>
          textTypes.has((input.getAttribute('type') ?? '').toLowerCase()) &&
          shown(input) &&
          !input.closest(
            '[data-dom-certification="ignore"], [aria-hidden="true"], [role="img"], [inert], [hidden]'
          )
      );
      const seen = new Set<Element>();
      for (const field of fields) {
        let group: Element | null = field.parentElement;
        let submit: Element | null = null;
        for (let depth = 0; group && depth < 4; depth += 1) {
          submit =
            Array.from(
              group.querySelectorAll(
                'button[type="submit"], input[type="submit"], form button:not([type])'
              )
            ).find(shown) ?? null;
          if (submit) break;
          group = group.parentElement;
        }
        if (!group || !submit || seen.has(group)) continue;
        seen.add(group);
        const style = getComputedStyle(group);
        const box = group.getBoundingClientRect();
        if (
          !style.display.includes('flex') ||
          style.flexDirection.startsWith('column') ||
          !framed(style) ||
          box.width > limits.maxWidth
        )
          continue;
        const fieldBox = field.getBoundingClientRect();
        const submitBox = submit.getBoundingClientRect();
        // A wrapped phone layout stacks the button under the field: one row each.
        if (
          submitBox.top >= fieldBox.bottom - 1 ||
          fieldBox.top >= submitBox.bottom - 1
        )
          continue;
        // Everything in the bar that renders ink: controls, media and text.
        const ink = Array.from(group.querySelectorAll('*')).filter(element => {
          if (!shown(element)) return false;
          if (element.matches('input, button, select, textarea, svg, img'))
            return true;
          return Array.from(element.childNodes).some(
            node =>
              node.nodeType === Node.TEXT_NODE &&
              (node.textContent ?? '').trim().length > 0
          );
        });
        const left = Math.min(
          ...ink.map(element => element.getBoundingClientRect().left)
        );
        const right = Math.max(
          ...ink.map(element => element.getBoundingClientRect().right)
        );
        const contentLeft =
          box.left +
          Number.parseFloat(style.borderLeftWidth) +
          Number.parseFloat(style.paddingLeft);
        const contentRight =
          box.right -
          Number.parseFloat(style.borderRightWidth) -
          Number.parseFloat(style.paddingRight);
        const contentWidth = contentRight - contentLeft;
        const allowed = Math.max(
          limits.deadSpaceMin,
          contentWidth * limits.deadSpaceShare
        );
        const leading = left - contentLeft;
        const trailing = contentRight - right;
        const elements = [describe(group), describe(field), describe(submit)];
        if (leading > allowed || trailing > allowed) {
          findings.push({
            kind: 'control-group-misfit',
            message: `${describe(group)} leaves ${round(Math.max(leading, trailing))}px of its ${round(contentWidth)}px bar empty ${leading > trailing ? 'before' : 'after'} its controls (allowed ${round(allowed)}px)`,
            elements,
            measurements: {
              leading: round(leading),
              trailing: round(trailing),
              contentWidth: round(contentWidth),
              allowed: round(allowed),
            },
          });
        }
        const fieldStyle = getComputedStyle(field);
        const heightGap = Math.abs(fieldBox.height - submitBox.height);
        if (framed(fieldStyle) && heightGap > limits.heightTolerance) {
          findings.push({
            kind: 'control-group-misfit',
            message: `${describe(field)} is ${round(fieldBox.height)}px tall beside a ${round(submitBox.height)}px ${describe(submit)} in one bar`,
            elements,
            measurements: {
              fieldHeight: round(fieldBox.height),
              submitHeight: round(submitBox.height),
            },
          });
        }
      }
      return findings;
    },
    {
      deadSpaceMin: CONTROL_GROUP_DEAD_SPACE_MIN_PX,
      deadSpaceShare: CONTROL_GROUP_DEAD_SPACE_MAX_SHARE,
      heightTolerance: CONTROL_GROUP_HEIGHT_TOLERANCE_PX,
      maxWidth: CONTROL_GROUP_MAX_WIDTH_PX,
    }
  );
}

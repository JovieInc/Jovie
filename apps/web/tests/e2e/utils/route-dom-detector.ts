import type { Page } from '@playwright/test';
import {
  MARKETING_PEN_CONTRACT_IDS,
  marketingPenSelector,
} from '@/data/marketing/penContracts';
import { getMarketingRecipe } from '@/data/marketing/recipes';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import { inspectBlankMedia } from './route-dom-blank-media';
import { inspectMarketingOutcomeDom } from './route-dom-outcome-dom';
import { inspectPaintedOrphans } from './route-dom-painted-orphans';

export {
  BLANK_MEDIA_CONTENT_CELL_SHARE_MIN,
  BLANK_MEDIA_DOMINANT_SHARE_MIN,
  BLANK_MEDIA_INK_DEPARTURE_MIN,
  BLANK_MEDIA_LUMA_STDDEV_MAX,
  inspectBlankMedia,
} from './route-dom-blank-media';
export {
  installLayoutShiftObserver,
  LAYOUT_SHIFT_BUDGET,
  measureLayoutShift,
} from './route-dom-layout-shift';

// Invariant consumer: JOV-INV-019 product-page-shows-product and
// one-hero-per-story, plus the public-profile extension in JOV-6915.

export const ROUTE_DOM_CERTIFICATION_SCHEMA =
  'jovie-route-dom-certification/v1' as const;

export type RouteDomFindingKind =
  | 'duplicate-hero'
  | 'semantic-duplicate'
  | 'text-dump-section'
  | 'unintended-overlap'
  | 'container-width-sheet'
  | 'unreachable-content'
  | 'raw-control'
  // Marketing taste invariants (ui.md, DESIGN_INVARIANTS.md). Ratcheted by
  // route-dom-marketing-baseline.json until existing routes are fixed.
  | 'nested-decorative-surface'
  | 'stranded-text'
  | 'heading-hierarchy-inversion'
  | 'clipped-heading'
  | 'misaligned-text-stack'
  | 'placeholder-copy'
  | 'orphaned-line'
  // Outcome detectors (2026-11-07 homepage miss): see OUTCOME_DETECTOR_MODES.
  | 'blank-media'
  | 'axis-mixing'
  | 'overlay-on-proof'
  | 'layout-shift';

/**
 * Outcome detectors added after the 2026-11-07 homepage shipped a blank
 * product image, placeholder profile copy, mixed text axes and a cookie banner
 * over proof. `blocking` kinds fail on any finding (strict zero) on marketing
 * routes. `calibrating` kinds are ratcheted through the taste baseline until
 * scripts/invariants/marketing-critic/calibrate.mjs shows precision >= 0.9
 * (Wilson lower bound) over enough labeled routes; promoting one is a one-line
 * change here plus its calibration evidence. Never advisory.
 */
export const OUTCOME_DETECTOR_MODES: Readonly<
  Record<
    'blank-media' | 'placeholder-copy' | 'axis-mixing' | 'overlay-on-proof',
    'blocking' | 'calibrating'
  >
> = {
  'blank-media': 'calibrating',
  'placeholder-copy': 'calibrating',
  'axis-mixing': 'calibrating',
  'overlay-on-proof': 'calibrating',
};

export const MARKETING_TASTE_FINDING_KINDS: readonly RouteDomFindingKind[] = [
  'nested-decorative-surface',
  'stranded-text',
  'heading-hierarchy-inversion',
  'clipped-heading',
  'misaligned-text-stack',
  'orphaned-line',
  ...(Object.entries(OUTCOME_DETECTOR_MODES)
    .filter(([, mode]) => mode === 'calibrating')
    .map(([kind]) => kind) as RouteDomFindingKind[]),
];

export interface RouteDomFinding {
  readonly kind: RouteDomFindingKind;
  readonly message: string;
  readonly elements: readonly string[];
  readonly measurements?: Readonly<Record<string, number>>;
}

export interface SemanticBlockSnapshot {
  readonly element: string;
  readonly heading: string;
  readonly lede: string;
  readonly normalizedCluster: string;
  readonly visible: boolean;
  readonly accessibilityTree: boolean;
  readonly indexableDocument: boolean;
  readonly stateScope: string | null;
}

export interface RouteDomSnapshot {
  readonly findings: readonly RouteDomFinding[];
  readonly semanticBlocks: readonly SemanticBlockSnapshot[];
  readonly ariaSnapshot: string;
  readonly inspectedAt: string;
  readonly documentUrl: string;
  readonly viewport: { readonly width: number; readonly height: number };
}

type DomRectParts = Record<
  'x' | 'y' | 'width' | 'height' | 'right' | 'bottom',
  number
>;

function getTerminalCtaVariant(routePath: string): string | undefined {
  const route = MARKETING_ROUTE_MANIFEST.find(entry => entry.url === routePath);
  if (!route?.recipeId) return undefined;

  // The recipe's closing action is a distinct beat from the hero and proof.
  const recipe = getMarketingRecipe(route.recipeId);
  if (recipe.arc.at(-1)?.section !== 'cta') return undefined;
  const binding = route.renderedSections.findLast(
    section =>
      section.kind === 'approved-section' && section.sectionId === 'cta'
  );
  return binding?.kind === 'approved-section' ? binding.variantId : undefined;
}

/**
 * Inspect the rendered browser DOM rather than source JSX. The semantic pass
 * intentionally includes CSS-hidden ordinary HTML because responsive
 * alternates remain indexable unless they are removed from the document.
 */
export async function inspectRouteDom(
  page: Page,
  options:
    | { readonly surface: 'marketing'; readonly routePath?: string }
    | { readonly surface: 'public-profile' }
): Promise<RouteDomSnapshot> {
  const terminalCtaVariant =
    options.surface === 'marketing'
      ? getTerminalCtaVariant(options.routePath ?? new URL(page.url()).pathname)
      : undefined;
  const { shell, section } = MARKETING_PEN_CONTRACT_IDS;
  const terminalCtaSelector = [shell.footerCta, shell.finalCta, section.cta]
    .map(marketingPenSelector)
    .join(',');
  const args = {
    surface: options.surface,
    terminalCtaVariant,
    terminalCtaSelector,
  };
  const [dom, ariaSnapshot] = await Promise.all([
    page.evaluate(args => {
      const { surface, terminalCtaVariant, terminalCtaSelector } = args;
      const findings: RouteDomFinding[] = [];
      const root =
        surface === 'public-profile'
          ? (document.querySelector(
              '[data-testid="public-profile-layout-shell"]'
            ) ?? document.body)
          : (document.querySelector('main') ?? document.body);

      const round = (value: number): number => Math.round(value * 100) / 100;
      const rectOf = (element: Element): DomRectParts => {
        const rect = element.getBoundingClientRect();
        return {
          x: round(rect.x),
          y: round(rect.y),
          width: round(rect.width),
          height: round(rect.height),
          right: round(rect.right),
          bottom: round(rect.bottom),
        };
      };
      const normalizedText = (value: string | null | undefined): string =>
        (value ?? '')
          .replace(/[\u2018\u2019]/g, "'")
          .replace(/[\u201c\u201d]/g, '"')
          .replace(/\s+/g, ' ')
          .trim()
          .toLocaleLowerCase('en-US');
      const describe = (element: Element): string => {
        const testId = element.getAttribute('data-testid');
        if (testId)
          return `${element.tagName.toLowerCase()}[data-testid="${testId}"]`;
        if (element.id) return `${element.tagName.toLowerCase()}#${element.id}`;
        const siblings = Array.from(
          element.parentElement?.children ?? []
        ).filter(candidate => candidate.tagName === element.tagName);
        const suffix =
          siblings.length > 1
            ? `:nth-of-type(${siblings.indexOf(element) + 1})`
            : '';
        return `${element.tagName.toLowerCase()}${suffix}`;
      };
      const isClipHidden = (element: Element): boolean => {
        // The sr-only recipe (1x1 box, clip:rect(0,0,0,0)) paints no ink and
        // neither do its descendants: a layout-rect check alone would audit
        // the clip-hidden compact slot at desktop widths as if it were on
        // screen (JOV-11623). Same visibility notion the heading check uses.
        for (
          let node: Element | null = element;
          node;
          node = node.parentElement
        ) {
          if (node instanceof HTMLElement) {
            const rect = node.getBoundingClientRect();
            if (rect.width > 1 || rect.height > 1) continue;
            const style = getComputedStyle(node);
            if (
              style.clip === 'rect(0px, 0px, 0px, 0px)' ||
              style.clipPath === 'inset(50%)'
            )
              return true;
          }
        }
        return false;
      };
      const isRendered = (element: Element): boolean => {
        const rect = element.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const style = getComputedStyle(element);
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          style.visibility !== 'collapse' &&
          Number.parseFloat(style.opacity || '1') > 0 &&
          !isClipHidden(element)
        );
      };
      const isAccessibilityExposed = (element: Element): boolean =>
        isRendered(element) &&
        !element.closest('[aria-hidden="true"], [inert]');
      const optedOut = (element: Element): boolean =>
        element.closest('[data-dom-certification="ignore"]') !== null;

      const topLevelSections = Array.from(
        root.querySelectorAll('section, article')
      ).filter(element => {
        const ancestor = element.parentElement?.closest('section, article');
        return !optedOut(element) && !(ancestor && root.contains(ancestor));
      });

      const ledeOf = (element: Element): Element | null =>
        element.querySelector('[data-lede]') ??
        Array.from(element.querySelectorAll('p')).find(candidate => {
          const className = candidate.getAttribute('class') ?? '';
          return (
            !/(?:^|[-_])(eyebrow|kicker)(?:$|[-_])/.test(className) &&
            normalizedText(candidate.textContent).length >= 20
          );
        }) ??
        element.querySelector('p');

      const semanticBlocks = topLevelSections.flatMap(element => {
        const heading = element.querySelector('h1, h2, h3');
        const lede = ledeOf(element);
        if (!heading || !lede) return [];
        const headingText = normalizedText(heading.textContent);
        const ledeText = normalizedText(lede.textContent);
        if (!headingText || !ledeText) return [];
        return [
          {
            element: describe(element),
            heading: headingText,
            lede: ledeText,
            normalizedCluster: `${headingText}\n${ledeText}`,
            visible: isRendered(element),
            accessibilityTree: isAccessibilityExposed(element),
            indexableDocument:
              !element.closest('template, noscript') &&
              !element.hasAttribute('data-noindex'),
            stateScope:
              element
                .closest('[data-certification-state-scope]')
                ?.getAttribute('data-certification-state-scope') ?? null,
          },
        ];
      });

      const semanticPairs = new Set<string>();
      for (const [leftIndex, left] of semanticBlocks.entries()) {
        if (!left?.indexableDocument) continue;
        for (const right of semanticBlocks.slice(leftIndex + 1)) {
          if (!right?.indexableDocument) continue;
          if (left.normalizedCluster !== right.normalizedCluster) continue;
          const explicitlyStateScoped =
            left.stateScope !== null &&
            right.stateScope !== null &&
            left.stateScope !== right.stateScope;
          if (explicitlyStateScoped) continue;
          const key = `${left.element}|${right.element}|${left.normalizedCluster}`;
          if (semanticPairs.has(key)) continue;
          semanticPairs.add(key);
          findings.push({
            kind: 'semantic-duplicate',
            message:
              'A heading and lede argument cluster is duplicated in the rendered, indexable document.',
            elements: [left.element, right.element],
          });
        }
      }

      const visibleTopLevelSections = topLevelSections.filter(isRendered);
      const intro = (element: Element) => {
        const heading = element.querySelector('h1, h2');
        const lede = ledeOf(element);
        return heading && lede
          ? {
              heading: normalizedText(heading.textContent),
              level: Number.parseInt(heading.tagName.slice(1), 10),
              lede: normalizedText(lede.textContent),
            }
          : null;
      };
      const isStandaloneIntro = (element: Element): boolean => {
        const semanticNodes = element.querySelectorAll(
          'h1, h2, p, [data-lede]'
        );
        const substantiveContent = element.querySelector(
          'a[href],article,button,canvas,dl,figure,form,iframe,img,input,ol,picture,pre,select,table,textarea,ul,video,[data-component],[data-testid*="card"],[data-testid*="mockup"],[class~="card"],[class*="-card"],[class*="mockup"]'
        );
        return semanticNodes.length === 2 && !substantiveContent;
      };
      for (const [index, first] of visibleTopLevelSections.entries()) {
        const second = visibleTopLevelSections[index + 1];
        if (!first || !second) continue;
        const firstIntro = intro(first);
        const secondIntro = intro(second);
        if (!firstIntro || !secondIntro) continue;
        if (
          firstIntro.level !== 1 ||
          secondIntro.level > 2 ||
          !isStandaloneIntro(first) ||
          !isStandaloneIntro(second)
        ) {
          continue;
        }
        findings.push({
          kind: 'duplicate-hero',
          message:
            'Adjacent top-level sections each present an h1/h2 introduction and lede.',
          elements: [describe(first), describe(second)],
        });
      }

      const heroIndex = visibleTopLevelSections.findIndex(
        element =>
          element.querySelector('h1') ??
          element.matches('[data-testid*="hero"], [class*="hero"]')
      );
      const richContentSelector =
        'img,picture,video,audio,canvas,svg,iframe,figure,article,table,form,a[href],button,input,select,textarea,[role="img"],[data-component],[class*="code"],[class*="cta"],[class*="feature"],[class*="grid"],[class*="panel"],[class*="step"],[class*="timeline"],[data-testid*="card"],[data-testid*="callout"],[data-testid*="mockup"],[class~="card"],[class*="-card"],[class*="callout"],[class*="mockup"]';
      if (heroIndex >= 0) {
        for (const element of visibleTopLevelSections.slice(heroIndex + 1)) {
          const text = normalizedText(element.textContent);
          if (text.length < 24 || element.querySelector(richContentSelector)) {
            continue;
          }
          const leafTags = Array.from(element.querySelectorAll('*'))
            .filter(candidate => candidate.children.length === 0)
            .map(candidate => candidate.tagName.toLowerCase());
          const textOnlyTags = new Set(
            'a br em h1 h2 h3 h4 h5 h6 li p span strong'.split(' ')
          );
          if (leafTags.every(tag => textOnlyTags.has(tag))) {
            findings.push({
              kind: 'text-dump-section',
              message:
                'A top-level section below the hero contains only headings, paragraphs, lists, and inline text.',
              elements: [describe(element)],
            });
          }
        }
      }

      const overlapSelector =
        'article,figure,table,h1,h2,h3,h4,h5,h6,p,ul,ol,[data-testid*="card"],[data-testid*="callout"],[data-testid*="mockup"],[class~="card"],[class*="-card"],[class*="callout"],[class*="mockup"]';
      const overlapCandidates = Array.from(
        root.querySelectorAll(overlapSelector)
      ).filter(
        element =>
          isRendered(element) &&
          !optedOut(element) &&
          element.getAttribute('data-overlap') !== 'intentional'
      );
      const overlapPairs = new Set<string>();
      for (const element of overlapCandidates) {
        const siblings = overlapCandidates.filter(
          candidate =>
            candidate !== element &&
            candidate.parentElement === element.parentElement
        );
        const firstRect = rectOf(element);
        for (const sibling of siblings) {
          const pair = [describe(element), describe(sibling)].sort();
          const pairKey = pair.join('|');
          if (overlapPairs.has(pairKey)) continue;
          overlapPairs.add(pairKey);
          const secondRect = rectOf(sibling);
          const overlapX = round(
            Math.min(firstRect.right, secondRect.right) -
              Math.max(firstRect.x, secondRect.x)
          );
          const overlapY = round(
            Math.min(firstRect.bottom, secondRect.bottom) -
              Math.max(firstRect.y, secondRect.y)
          );
          if (overlapX > 2 && overlapY > 2) {
            findings.push({
              kind: 'unintended-overlap',
              message:
                'Sibling cards, callouts, mockups, or text blocks overlap by more than 2px.',
              elements: pair,
              measurements: { overlapX, overlapY },
            });
          }
        }
      }

      if (surface === 'marketing') {
        const visibleIn = (element: Element): boolean =>
          isRendered(element) &&
          !optedOut(element) &&
          !element.closest('[aria-hidden="true"], [inert]');
        const px = (value: string): number => Number.parseFloat(value) || 0;
        const isSurface = (element: Element): boolean => {
          const style = getComputedStyle(element);
          const bordered =
            ['Top', 'Right', 'Bottom', 'Left'].filter(
              side =>
                px(
                  style.getPropertyValue(`border-${side.toLowerCase()}-width`)
                ) > 0 &&
                style.getPropertyValue(`border-${side.toLowerCase()}-style`) !==
                  'none'
            ).length === 4;
          const shadowed = style.boxShadow !== 'none';
          return (bordered || shadowed) && px(style.borderTopLeftRadius) >= 8;
        };
        const interactive =
          'a,button,input,select,textarea,label,[role="button"],[role="tab"],[role="dialog"],dialog';

        // 1. Decorative surface nested in another (ui.md "nested decorative
        //    carding"). Small chips/badges inside a card are fine: the inner
        //    surface must cover at least half of the outer one.
        const surfaces = Array.from(root.querySelectorAll('*')).filter(
          element =>
            visibleIn(element) &&
            !element.matches(interactive) &&
            !element.closest('form') &&
            isSurface(element)
        );
        const decorated = new Set(surfaces);
        const nestedPairs = new Set<Element>();
        for (const inner of surfaces) {
          const innerRect = rectOf(inner);
          for (
            let outer = inner.parentElement;
            outer;
            outer = outer.parentElement
          ) {
            if (!decorated.has(outer) || nestedPairs.has(outer)) continue;
            // A phone's own screen inside its body is device anatomy, not
            // nested carding: the official bezel and the code-built
            // MarketingDevice (components/marketing/device/).
            if (
              outer === inner.parentElement &&
              ((outer.matches(
                'figure.official-iphone-frame[data-device="official-iphone"]'
              ) &&
                inner.matches('.official-iphone-frame__screen')) ||
                (outer.matches('.marketing-device__body') &&
                  inner.matches('.marketing-device__screen')))
            ) {
              continue;
            }
            const outerRect = rectOf(outer);
            const coverage =
              (innerRect.width * innerRect.height) /
              Math.max(1, outerRect.width * outerRect.height);
            // Overflowing children (coverage > 1) are not visually nested.
            if (coverage < 0.5 || coverage > 1.02) continue;
            nestedPairs.add(outer);
            findings.push({
              kind: 'nested-decorative-surface',
              message:
                'A bordered or shadowed rounded surface wraps another one covering most of it.',
              elements: [describe(outer), describe(inner)],
              measurements: { coverage: round(coverage) },
            });
          }
        }

        // 2. Copy stranded between composed blocks (MKT-D06): a paragraph
        //    outside any section whose only siblings are composed blocks.
        const composed =
          'section,article,header,footer,figure,form,li,dialog,nav,aside,table,[role="dialog"]';
        for (const paragraph of Array.from(root.querySelectorAll('p'))) {
          if (!visibleIn(paragraph) || paragraph.closest(composed)) continue;
          if (!normalizedText(paragraph.textContent)) continue;
          const siblings = Array.from(
            paragraph.parentElement?.children ?? []
          ).filter(element => element !== paragraph && visibleIn(element));
          if (
            siblings.length === 0 ||
            !siblings.every(element => element.matches(composed))
          ) {
            continue;
          }
          findings.push({
            kind: 'stranded-text',
            message:
              'A paragraph sits alone between composed sections instead of inside one.',
            elements: [describe(paragraph)],
          });
        }

        // 3. A competing section heading must not out-scale the page headline.
        // The recipe's approved closing CTA has its own display treatment.
        const h1 = Array.from(root.querySelectorAll('h1')).find(visibleIn);
        if (h1) {
          const closingSection = terminalCtaVariant
            ? Array.from(root.querySelectorAll(terminalCtaSelector)).findLast(
                section =>
                  visibleIn(section) &&
                  section.getAttribute('data-marketing-variant') ===
                    terminalCtaVariant
              )
            : undefined;
          const closingHeading = Array.from(
            closingSection?.querySelectorAll('h2') ?? []
          ).find(visibleIn);
          const h1Size = px(getComputedStyle(h1).fontSize);
          for (const heading of Array.from(root.querySelectorAll('h2, h3'))) {
            if (!visibleIn(heading)) continue;
            const size = px(getComputedStyle(heading).fontSize);
            if (heading === closingHeading || size <= h1Size + 1) continue;
            findings.push({
              kind: 'heading-hierarchy-inversion',
              message: `${heading.tagName.toLowerCase()} renders larger than the page h1.`,
              elements: [describe(heading), describe(h1)],
              measurements: { headingPx: size, h1Px: h1Size },
            });
          }
        }

        // 4. Headings must not be truncated (JOV-6906). Tight display
        //    leading makes glyphs overflow their box without hiding text, so
        //    measure the clamp itself: the unclamped height must fit.
        const inkContext = document.createElement('canvas').getContext('2d');
        for (const heading of Array.from(root.querySelectorAll('h1, h2, h3'))) {
          if (!visibleIn(heading) || !(heading instanceof HTMLElement)) {
            continue;
          }
          const style = getComputedStyle(heading);
          const headingRect = heading.getBoundingClientRect();
          // Tailwind's sr-only headings remain accessible but have no visible
          // ink, just as in the image-contrast detector.
          if (
            headingRect.width <= 1 &&
            headingRect.height <= 1 &&
            (style.clip === 'rect(0px, 0px, 0px, 0px)' ||
              style.clipPath === 'inset(50%)')
          ) {
            continue;
          }
          const clamp = style.getPropertyValue('-webkit-line-clamp');
          const clipsY =
            style.overflowY === 'hidden' || style.overflowY === 'clip';
          let hiddenY = 0;
          if ((clamp && clamp !== 'none') || clipsY) {
            // A clamp is often paired with a block-size cap (the marketing h1
            // two-line rule), so lifting the clamp alone measures the capped
            // box and misses the hidden lines (/launch hero, 2026-10-04).
            const clampedHeight = heading.getBoundingClientRect().height;
            const lifted = [
              ['-webkit-line-clamp', 'unset'],
              ['max-block-size', 'none'],
              ['max-height', 'none'],
            ] as const;
            const previous = lifted.map(([name]) => [
              name,
              heading.style.getPropertyValue(name),
              heading.style.getPropertyPriority(name),
            ]);
            for (const [name, value] of lifted) {
              heading.style.setProperty(name, value, 'important');
            }
            const fullHeight = heading.getBoundingClientRect().height;
            for (const [name, value, priority] of previous) {
              heading.style.setProperty(name, value, priority);
            }
            hiddenY = fullHeight - clampedHeight;
          }
          const lineHeight =
            px(style.lineHeight) || px(style.fontSize) * 1.2 || 16;
          const hiddenX =
            style.textOverflow === 'ellipsis'
              ? heading.scrollWidth - heading.clientWidth
              : 0;
          // scrollHeight includes the font box's empty descent and positioned
          // descendants. Measure painted text instead: Range locates each
          // glyph's baseline; canvas gives its actual ascent/descent.
          let clippedInk = 0;
          if (
            clipsY &&
            inkContext &&
            heading.scrollHeight > heading.clientHeight + 1
          ) {
            const clipTop = headingRect.top + px(style.borderTopWidth);
            const clipBottom = headingRect.bottom - px(style.borderBottomWidth);
            const walker = document.createTreeWalker(
              heading,
              NodeFilter.SHOW_TEXT
            );
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const parent = node.parentElement;
              if (!parent || !visibleIn(parent)) continue;
              const textStyle = getComputedStyle(parent);
              inkContext.font = `${textStyle.fontStyle} ${textStyle.fontWeight} ${textStyle.fontSize} ${textStyle.fontFamily}`;
              const range = document.createRange();
              const text = node.textContent ?? '';
              let offset = 0;
              for (const glyph of text) {
                range.setStart(node, offset);
                offset += glyph.length;
                range.setEnd(node, offset);
                if (!glyph.trim()) continue;
                const rect = range.getBoundingClientRect();
                const paintedGlyph =
                  textStyle.textTransform === 'uppercase'
                    ? glyph.toLocaleUpperCase()
                    : textStyle.textTransform === 'lowercase'
                      ? glyph.toLocaleLowerCase()
                      : glyph;
                const ink = inkContext.measureText(paintedGlyph);
                const baseline = rect.top + ink.fontBoundingBoxAscent;
                clippedInk = Math.max(
                  clippedInk,
                  clipTop - (baseline - ink.actualBoundingBoxAscent),
                  baseline + ink.actualBoundingBoxDescent - clipBottom
                );
              }
            }
          }
          if (clippedInk <= 1) clippedInk = 0;
          if (hiddenY < lineHeight / 2 && hiddenX <= 2 && clippedInk === 0) {
            continue;
          }
          findings.push({
            kind: 'clipped-heading',
            message:
              clippedInk > 0 && hiddenY < lineHeight / 2 && hiddenX <= 2
                ? 'A heading clips glyph ink (descenders) at its block-size cap.'
                : 'A heading is clamped or clipped and hides part of its text.',
            elements: [describe(heading)],
            measurements: {
              hiddenY: round(hiddenY),
              hiddenX: round(hiddenX),
              clippedInk: round(clippedInk),
            },
          });
        }

        // 5. Heading, lede, and actions in one stack share an axis. Text
        //    axis comes from text-align (not ink, which includes clamped
        //    lines); actions use the union of their controls.
        const controlSelector = 'a[href],button,input,select,textarea';
        type Axis = { readonly mode: 'left' | 'center'; readonly at: number };
        const textAxis = (element: Element): Axis => {
          const style = getComputedStyle(element);
          const rect = rectOf(element);
          return style.textAlign === 'center'
            ? { mode: 'center', at: rect.x + rect.width / 2 }
            : { mode: 'left', at: rect.x + px(style.paddingLeft) };
        };
        for (const heading of Array.from(root.querySelectorAll('h1, h2'))) {
          if (!visibleIn(heading)) continue;
          const siblings = Array.from(heading.parentElement?.children ?? []);
          const after = siblings.slice(siblings.indexOf(heading) + 1);
          const lede = after.find(
            element => element.tagName === 'P' && visibleIn(element)
          );
          const actions = after.find(
            element =>
              element.tagName !== 'P' &&
              visibleIn(element) &&
              (element.matches(controlSelector) ||
                element.querySelector(controlSelector))
          );
          if (!lede || !actions) continue;
          const controls = (
            actions.matches(controlSelector)
              ? [actions]
              : Array.from(actions.querySelectorAll(controlSelector))
          ).filter(visibleIn);
          if (controls.length === 0) continue;
          // A form's field sits inside its own framed box (prefix, padding);
          // the form's edge is the visible action edge.
          const form = actions.matches('form')
            ? actions
            : actions.querySelector('form');
          const boxes = form && visibleIn(form) ? [form] : controls;
          const actionLeft = Math.min(...boxes.map(c => rectOf(c).x));
          const actionRight = Math.max(...boxes.map(c => rectOf(c).right));
          const headingAxis = textAxis(heading);
          const ledeAxis = textAxis(lede);
          const actionAt =
            headingAxis.mode === 'center'
              ? (actionLeft + actionRight) / 2
              : actionLeft;
          const aligned =
            headingAxis.mode === ledeAxis.mode &&
            Math.abs(headingAxis.at - ledeAxis.at) <= 6 &&
            Math.abs(headingAxis.at - actionAt) <= 6;
          if (aligned) continue;
          findings.push({
            kind: 'misaligned-text-stack',
            message:
              'A heading, its lede, and its actions do not share one left edge or center axis.',
            elements: [describe(heading), describe(lede), describe(actions)],
            measurements: {
              headingAt: round(headingAxis.at),
              ledeAt: round(ledeAxis.at),
              actionAt: round(actionAt),
            },
          });
        }
      }

      if (surface === 'public-profile') {
        const viewportRect: DomRectParts = {
          x: 0,
          y: 0,
          width: window.innerWidth,
          height: window.innerHeight,
          right: window.innerWidth,
          bottom: window.innerHeight,
        };
        const profileContainer = document.querySelector(
          '[data-testid="profile-compact-shell"]'
        );
        const dialogs = Array.from(
          document.querySelectorAll(
            'dialog[open], [role="dialog"][aria-modal="true"], [data-vaul-drawer][data-state="open"]'
          )
        ).filter(element => isRendered(element) && !optedOut(element));
        const profileInspectionRoots = [root, ...dialogs];
        for (const dialog of dialogs) {
          const dialogRect = rectOf(dialog);
          const ancestorContainer = dialog.closest(
            '[data-sheet-container], [data-testid="profile-compact-shell"]'
          );
          const candidateContainer = ancestorContainer ?? profileContainer;
          const candidateRect = candidateContainer
            ? rectOf(candidateContainer)
            : viewportRect;
          const containerRect =
            candidateRect.width < viewportRect.width - 2
              ? candidateRect
              : viewportRect;
          const widthDelta = round(
            Math.abs(containerRect.width - dialogRect.width)
          );
          const leftDelta = round(Math.abs(containerRect.x - dialogRect.x));
          if (widthDelta > 2 || leftDelta > 2) {
            findings.push({
              kind: 'container-width-sheet',
              message:
                'An open sheet, drawer, or dialog does not span its phone-column or viewport container within 2px.',
              elements: [
                describe(dialog),
                describe(candidateContainer ?? root),
              ],
              measurements: { widthDelta, leftDelta },
            });
          }
        }

        const clippedContainers = Array.from(
          new Set(
            profileInspectionRoots.flatMap(inspectionRoot =>
              Array.from(inspectionRoot.querySelectorAll('*'))
            )
          )
        ).filter(element => {
          if (!isRendered(element) || optedOut(element)) return false;
          const style = getComputedStyle(element);
          const clips = ['hidden', 'clip'].includes(style.overflowY);
          const className = element.getAttribute('class') ?? '';
          const explicitlySized =
            element instanceof HTMLElement &&
            (element.style.height !== '' || element.style.maxHeight !== '');
          return (
            clips &&
            (explicitlySized ||
              /(?:^|\s)(?:h-|max-h-|min-h-|.*height)/.test(className))
          );
        });
        for (const container of clippedContainers) {
          const containerRect = rectOf(container);
          const overflowingContent = Array.from(
            container.querySelectorAll(
              'a[href], button, h1, h2, h3, h4, h5, h6, li, p, [role="button"], [role="link"]'
            )
          ).filter(element => {
            if (!isRendered(element)) return false;
            if (element.closest('[data-modal-backdrop]')) return false;
            const rect = rectOf(element);
            return (
              rect.bottom > containerRect.bottom + 2 ||
              rect.y < containerRect.y - 2
            );
          });
          const unreachable = overflowingContent.find(element => {
            let ancestor = element.parentElement;
            while (ancestor && ancestor !== container) {
              const style = getComputedStyle(ancestor);
              if (
                ['auto', 'scroll'].includes(style.overflowY) &&
                ancestor.scrollHeight > ancestor.clientHeight + 2
              ) {
                return false;
              }
              ancestor = ancestor.parentElement;
            }
            return true;
          });
          if (unreachable) {
            findings.push({
              kind: 'unreachable-content',
              message:
                'Meaningful content exceeds a fixed-height overflow-hidden container without a scrollable region.',
              elements: [describe(container), describe(unreachable)],
              measurements: {
                containerHeight: containerRect.height,
                contentBottomDelta: round(
                  rectOf(unreachable).bottom - containerRect.bottom
                ),
              },
            });
          }
        }

        const rawControls = Array.from(
          new Set(
            profileInspectionRoots.flatMap(inspectionRoot =>
              Array.from(inspectionRoot.querySelectorAll('button, a[href]'))
            )
          )
        )
          .filter(element => isRendered(element) && !optedOut(element))
          .filter(element => {
            if (element.getAttribute('class')?.trim()) return false;
            return Boolean(
              element.closest(
                'header, nav, dialog, [role="dialog"], [data-testid*="chrome"], [data-testid*="drawer"]'
              )
            );
          });
        for (const control of rawControls) {
          findings.push({
            kind: 'raw-control',
            message:
              'Product chrome renders an unstyled button or link without a class.',
            elements: [describe(control)],
          });
        }
      }

      return {
        findings,
        semanticBlocks,
        documentUrl: window.location.href,
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    }, args),
    page.locator('body').ariaSnapshot(),
  ]);

  const marketingFindings =
    options.surface === 'marketing'
      ? [
          ...(await inspectPaintedOrphans(page)),
          ...(await inspectMarketingOutcomeDom(page)),
          ...(await inspectBlankMedia(page)),
        ]
      : [];
  return {
    ...dom,
    findings: [...dom.findings, ...marketingFindings],
    ariaSnapshot,
    inspectedAt: new Date().toISOString(),
  };
}

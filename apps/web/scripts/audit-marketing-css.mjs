import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import {
  MARKETING_SOURCE_ROOTS,
  REPO_ROOT,
  relPath,
  walkFiles,
} from '../../../scripts/invariants/art-direction/paths.mjs';

const { list, parse } = postcss;
const CSS_ROOTS = [
  ...MARKETING_SOURCE_ROOTS,
  'apps/web/components/site',
  'apps/web/components/features/home',
  'apps/web/components/features/pricing',
  'apps/web/components/features/visibility-audit',
];
const FONT_SIZE = /^(\d*\.?\d+)(px|rem)$/i;
const FOOTER_SELECTOR =
  /(?:^|[\s>+~])\.(?:marketing-footer-premium|system-b-mounted-home-footer|mf-baseband)(?:[.#:\[][^\s>+~]*)?$/;
const HORIZONTAL_BORDER = /^border-(?:top|bottom|block-start|block-end)$/i;
const FADE_TOKEN = '--mf-fade-rule';
const FOOTER_RULE =
  'Fade marketing footer separators at both ends instead of drawing a solid hairline';

export function isCanonicalFooterSeam(file, declaration) {
  return (
    file === 'components/site/MarketingFooter.css' &&
    declaration.parent.selector === '.marketing-footer-premium' &&
    declaration.prop === FADE_TOKEN &&
    declaration.value.replace(/\s+/g, '') ===
      'linear-gradient(toright,transparent,var(--mf-hairline),transparent)'
  );
}

function declaredSize(value) {
  const match = FONT_SIZE.exec(value);
  return match
    ? Number(match[1]) * (match[2].toLowerCase() === 'rem' ? 16 : 1)
    : null;
}

function fontSize(declaration) {
  const prop = declaration.prop.toLowerCase();
  if (prop === 'font-size') return declaredSize(declaration.value);
  if (prop !== 'font') return null;
  for (const part of list.space(
    list.split(declaration.value, ['/'], false)[0]
  )) {
    const size = declaredSize(part);
    if (size !== null) return size;
  }
  return null;
}

function isHorizontalFade(value) {
  const gradient = /^linear-gradient\(([\s\S]*)\)$/i.exec(value);
  if (!gradient) return false;
  const [direction, first, ...rest] = list.comma(gradient[1]);
  const transparent = /^transparent(?:\s+\d+(?:\.\d+)?%)?$/i;
  return (
    /^(?:to (?:left|right)|(?:90|270)deg)$/i.test(direction) &&
    rest.length >= 2 &&
    transparent.test(first) &&
    transparent.test(rest.at(-1))
  );
}

function isHardFooterBorder(declaration) {
  if (!HORIZONTAL_BORDER.test(declaration.prop)) return false;
  const { parent } = declaration;
  if (
    parent.type !== 'rule' ||
    !list
      .comma(parent.selector)
      .some(selector => FOOTER_SELECTOR.test(selector))
  ) {
    return false;
  }
  const value = list.space(declaration.value.toLowerCase());
  if (
    !value.includes('solid') ||
    !value.some(part => part === '1px' || part === 'var(--space-px)') ||
    value.includes('transparent')
  ) {
    return false;
  }
  const image = parent.nodes.findLast(
    node => node.type === 'decl' && node.prop === 'border-image'
  );
  if (!declaration.important || image?.important) {
    if (image?.value === `var(${FADE_TOKEN}) 1`) return false;
    if (
      image?.value.endsWith(' 1') &&
      isHorizontalFade(image.value.slice(0, -2))
    )
      return false;
  }
  return true;
}

export function checkMarketingCss(source, file) {
  const findings = [];
  parse(source, { from: file }).walkDecls(declaration => {
    const add = (id, rule) =>
      findings.push({
        id,
        severity: 'error',
        rule,
        file,
        line: declaration.source.start.line,
        text: `${declaration.prop}: ${declaration.value.replace(/\s+/g, ' ')}`,
      });
    const size = fontSize(declaration);
    if (size !== null && size < 12) {
      add('ASR-005', 'Use at least 12px for a literal marketing font size');
    }
    if (
      (declaration.prop === FADE_TOKEN &&
        !isHorizontalFade(declaration.value)) ||
      isHardFooterBorder(declaration)
    ) {
      add('ASR-051', FOOTER_RULE);
    }
  });
  return findings;
}

export function auditMarketingCss(repoRoot = REPO_ROOT) {
  const sources = walkFiles(repoRoot, CSS_ROOTS, {
    exts: new Set(['.css']),
  }).sort();
  if (sources.length === 0) throw new Error('No marketing stylesheets found');
  const findings = sources.flatMap(file =>
    checkMarketingCss(readFileSync(file, 'utf8'), relPath(repoRoot, file))
  );
  return { scannedFiles: sources.length, findings };
}

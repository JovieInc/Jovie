/**
 * Small in-memory production pages for the reviewer's unit tests. Each page
 * is built the way loadSite builds one (parsed HTML plus its stylesheets), so
 * the checks run exactly as they do against production.
 */
import { inlineStyles, parseHtml } from '../html.mjs';

export const BASE = 'https://jov.ie';

/** Production-shaped tokens: the .public-container column is 71px at 1440. */
export const TOKENS_CSS = `
:root{--ds-public-gutter:1rem;--ds-public-content-max:1298px}
@media (min-width:1024px){:root{--ds-public-gutter:2.5rem}}
body{margin:0;color:#f5f5f5;background-color:#0a0a0a}
.public-container{width:min(100% - (var(--ds-public-gutter) * 2), var(--ds-public-content-max));margin-inline:auto}
.cta{background-color:#11afff;color:#0a0a0a}
.narrow{max-width:800px;margin-inline:auto}
.glow{background-color:#24f6d2}
.verified-badge{color:#0084d1}
.mark-loose{color:#0084d1}
.spotify{color:#1db954}
`;

export const NAV = [
  ['Product', '/product'],
  ['Pricing', '/pricing'],
  ['Customers', '/customers'],
];

export function header({ presentation = 'marketing', links = NAV } = {}) {
  return `<header data-testid="header-nav" data-presentation="${presentation}"><nav>${links
    .map(([label, href]) => `<a href="${href}">${label}</a>`)
    .join('')}</nav></header>`;
}

export function footer({
  variant = 'regular',
  links = ['/legal/terms', '/legal/privacy'],
  ctaBand = false,
} = {}) {
  const band = ctaBand
    ? '<section data-testid="marketing-footer-cta"><a href="/signup">Start</a></section>'
    : '';
  return `${band}<footer data-testid="marketing-footer" data-footer-variant="${variant}">${links
    .map(href => `<a href="${href}">${href}</a>`)
    .join('')}</footer>`;
}

export function html({
  title = 'Jovie',
  css = TOKENS_CSS,
  head = header(),
  main = '',
  foot = footer(),
} = {}) {
  return `<!doctype html><html><head><title>${title}</title><style>${css}</style></head><body>${head}<main>${main}</main>${foot}</body></html>`;
}

export function page(path, kind, source, status = 200) {
  const doc = parseHtml(source);
  return {
    path,
    kind,
    url: `${BASE}${path}`,
    status,
    finalUrl: `${BASE}${path}`,
    html: source,
    doc,
    sheets: inlineStyles(doc),
  };
}

export const columnMain = (text = 'Your music, one link') =>
  `<section class="public-container"><h1>${text}</h1><p>Everything fans need.</p></section>`;

export function home(extra = '') {
  return page('/', 'marketing', html({ main: `${columnMain()}${extra}` }));
}

export function notFound(
  path,
  {
    heading = 'Page not found',
    withHeader = true,
    status = 404,
    title = 'Page not found | Jovie',
  } = {}
) {
  return page(
    path,
    'not-found',
    html({
      title,
      head: withHeader ? header() : '',
      main: `<section class="public-container"><h1>${heading}</h1></section>`,
    }),
    status
  );
}

export function config(overrides = {}) {
  return {
    base: BASE,
    reference: '/',
    maxPageLoads: 25,
    viewport: { width: 1440, height: 900, colorScheme: 'dark' },
    routes: [],
    probes: [],
    colors: {
      exempt: [
        {
          selector: '[data-dsp-icon], [data-dsp-provider]',
          reason: 'service logos',
        },
      ],
      marksAllowedWithin: '[class*=verified]',
    },
    ...overrides,
  };
}

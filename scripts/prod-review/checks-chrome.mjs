/**
 * Site chrome checks over server-rendered production HTML: one header, one
 * footer, one 404. Each returns { rule, title, findings, checked }.
 */
import {
  findAll,
  findFirst,
  flightPayload,
  titles,
  visibleText,
} from './html.mjs';

export const RULES = Object.freeze({
  header: 'prod-review-one-header',
  footer: 'prod-review-one-footer',
  container: 'prod-review-container-edge',
  notFound: 'prod-review-not-found',
  claims: 'prod-review-claims',
  colors: 'prod-review-colors',
});

function pathOf(href, base) {
  try {
    const u = new URL(href, base);
    return u.origin === new URL(base).origin ? u.pathname : u.toString();
  } catch {
    return String(href);
  }
}

function linkList(root, base) {
  return findAll(root, el => el.tag === 'a' && 'href' in el.attrs).map(a => ({
    label: visibleText(a),
    path: pathOf(a.attrs.href, base),
  }));
}

/** The site header's signature: presentation and its links (label → path). */
export function headerSignature(page, base) {
  const header = findFirst(
    page.doc.body,
    el => el.tag === 'header' && el.attrs['data-testid'] === 'header-nav'
  );
  if (!header) return null;
  return {
    presentation: header.attrs['data-presentation'] ?? '(none)',
    links: linkList(header, base),
  };
}

/** The footer's signature: variant, its link targets and the CTA band above it. */
export function footerSignature(page, base) {
  const footer = findFirst(
    page.doc.body,
    el => el.tag === 'footer' && el.attrs['data-testid'] === 'marketing-footer'
  );
  if (!footer) return null;
  const band = findFirst(
    page.doc.body,
    el => el.attrs['data-testid'] === 'marketing-footer-cta'
  );
  return {
    variant: footer.attrs['data-footer-variant'] ?? '(none)',
    links: linkList(footer, base).map(l => l.path),
    ctaBand: Boolean(band),
  };
}

const fmtLinks = links =>
  links.map(l => `${l.label || '(no text)'} -> ${l.path}`).join(' | ');

function diffHeader(ref, sig) {
  const out = [];
  if (ref.presentation !== sig.presentation)
    out.push(
      `header presentation "${sig.presentation}" (homepage: "${ref.presentation}")`
    );
  const key = l => `${l.label}\u0000${l.path}`;
  const refKeys = ref.links.map(key);
  const sigKeys = sig.links.map(key);
  const missing = ref.links.filter(l => !sigKeys.includes(key(l)));
  const extra = sig.links.filter(l => !refKeys.includes(key(l)));
  if (missing.length) out.push(`missing ${fmtLinks(missing)}`);
  if (extra.length) out.push(`not on homepage ${fmtLinks(extra)}`);
  if (!missing.length && !extra.length && refKeys.join() !== sigKeys.join())
    out.push(`nav order differs: ${fmtLinks(sig.links)}`);
  return out;
}

function referencePage(ctx) {
  return ctx.pages.find(p => p.path === ctx.config.reference && p.doc);
}

function unreadable(rule, title, page) {
  return {
    rule,
    url: page.url,
    message: `page could not be read (${page.error ?? `HTTP ${page.status}`})`,
  };
}

export function checkHeader(ctx) {
  const rule = RULES.header;
  const title = 'Every marketing page uses the homepage header';
  const findings = [];
  const ref = referencePage(ctx);
  const refSig = ref && headerSignature(ref, ctx.config.base);
  if (!refSig) {
    findings.push({
      rule,
      url: ref?.url ?? ctx.config.reference,
      message: 'homepage has no site header to compare against',
    });
    return { rule, title, findings, checked: 0 };
  }
  let checked = 0;
  for (const page of ctx.pages.filter(
    p => p.kind === 'marketing' && p !== ref
  )) {
    if (!page.doc || page.status !== 200) {
      findings.push(unreadable(rule, title, page));
      continue;
    }
    checked++;
    const sig = headerSignature(page, ctx.config.base);
    if (!sig) {
      findings.push({
        rule,
        url: page.url,
        message: 'no site header in the server HTML',
      });
      continue;
    }
    const diff = diffHeader(refSig, sig);
    if (diff.length)
      findings.push({ rule, url: page.url, message: diff.join('; ') });
  }
  return { rule, title, findings, checked, reference: fmtLinks(refSig.links) };
}

export function checkFooter(ctx) {
  const rule = RULES.footer;
  const title = 'Every marketing page uses the homepage footer';
  const findings = [];
  const ref = referencePage(ctx);
  const refSig = ref && footerSignature(ref, ctx.config.base);
  if (!refSig) {
    findings.push({
      rule,
      url: ref?.url ?? ctx.config.reference,
      message: 'homepage has no marketing footer to compare against',
    });
    return { rule, title, findings, checked: 0 };
  }
  let checked = 0;
  for (const page of ctx.pages.filter(
    p => p.kind === 'marketing' && p !== ref
  )) {
    if (!page.doc || page.status !== 200) {
      findings.push(unreadable(rule, title, page));
      continue;
    }
    checked++;
    const sig = footerSignature(page, ctx.config.base);
    if (!sig) {
      findings.push({
        rule,
        url: page.url,
        message: 'no marketing footer in the server HTML',
      });
      continue;
    }
    const out = [];
    if (sig.variant !== refSig.variant)
      out.push(
        `footer variant "${sig.variant}" (homepage: "${refSig.variant}")`
      );
    const missing = refSig.links.filter(l => !sig.links.includes(l));
    const extra = sig.links.filter(l => !refSig.links.includes(l));
    if (sig.links.length !== refSig.links.length)
      out.push(
        `${sig.links.length} footer links (homepage: ${refSig.links.length})`
      );
    if (missing.length) out.push(`missing ${missing.join(', ')}`);
    if (extra.length) out.push(`not on homepage ${extra.join(', ')}`);
    if (sig.ctaBand !== refSig.ctaBand)
      out.push(
        sig.ctaBand
          ? 'adds a footer CTA band the homepage does not have'
          : 'drops the homepage footer CTA band'
      );
    if (out.length)
      findings.push({ rule, url: page.url, message: out.join('; ') });
  }
  return { rule, title, findings, checked };
}

/** Not-found headings a response ships: rendered ones first, then streamed. */
export function notFoundDesigns(page) {
  const designs = new Set();
  for (const h1 of findAll(page.doc.body, el => el.tag === 'h1')) {
    const text = visibleText(h1);
    if (/not found|can['’]t find|doesn['’]t exist|\b404\b/i.test(text))
      designs.add(text);
  }
  const flight = flightPayload(page.html);
  const re =
    /\["\$","h1",null,\{"className":"([^"]*)","children":"([^"]{1,80})"/g;
  for (const m of flight.matchAll(re)) {
    if (/\bnext-error-h1\b/.test(m[1])) continue;
    if (/not found|can['’]t find|doesn['’]t exist|\b404\b/i.test(m[2]))
      designs.add(m[2]);
  }
  return [...designs];
}

export function checkNotFound(ctx) {
  const rule = RULES.notFound;
  const title = 'One 404 design, with the site header';
  const findings = [];
  const probes = ctx.pages.filter(p => p.kind === 'not-found');
  const ref = referencePage(ctx);
  const refSig = ref && headerSignature(ref, ctx.config.base);
  const byDesign = new Map();
  const byTitle = new Map();
  for (const page of probes) {
    if (!page.doc) {
      findings.push(unreadable(rule, title, page));
      continue;
    }
    if (page.status !== 404)
      findings.push({
        rule,
        url: page.url,
        message: `missing page answers HTTP ${page.status}, not 404`,
      });
    const sig = headerSignature(page, ctx.config.base);
    if (!sig)
      findings.push({
        rule,
        url: page.url,
        message: 'no site header in the 404 server HTML',
      });
    else if (refSig) {
      const diff = diffHeader(refSig, sig);
      if (diff.length)
        findings.push({
          rule,
          url: page.url,
          message: `404 header differs: ${diff.join('; ')}`,
        });
    }
    const pageTitle = titles(page.doc)[0] ?? '(no title)';
    if (!byTitle.has(pageTitle)) byTitle.set(pageTitle, []);
    byTitle.get(pageTitle).push(page.path);
    for (const design of notFoundDesigns(page)) {
      if (!byDesign.has(design)) byDesign.set(design, []);
      byDesign.get(design).push(page.path);
    }
  }
  if (byDesign.size > 1)
    findings.push({
      rule,
      url: probes.map(p => p.path).join(', '),
      message: `${byDesign.size} different 404 designs ship: ${[...byDesign].map(([d, paths]) => `"${d}" (${paths.join(', ')})`).join('; ')}`,
    });
  if (byTitle.size > 1)
    findings.push({
      rule,
      url: probes.map(p => p.path).join(', '),
      message: `404 pages disagree on <title>: ${[...byTitle].map(([t, paths]) => `"${t}" (${paths.join(', ')})`).join('; ')}`,
    });
  return { rule, title, findings, checked: probes.length };
}

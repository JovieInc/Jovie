// Paste into the pen.dev MCP `execute` tool after setting: globalThis.ROOT = '<frame id>'; (or an array of page frame ids).
// Prints marketing design-rule violations (ledger: docs/design-system/DESIGN_LEARNING_LEDGER.md):
// H1/H2 > 2 lines, H3 > 3 lines, eyebrow > 1 line; text contrast < 4.5 (3 at 24px+) against the nearest solid
// ancestor fill; chromatic fills (chroma > 40) over 24x24; more than one chromatic hue per top-level section;
// grid lattices (3+ thin parallel lines in one frame, or dashed strokes); framed image/shader media >= 240px wide
// off 2:1, 2.40:1, 16:9 (+-2%; frameless fade bands are exempt); header frames whose direct children do not share
// one vertical centre (+-0.5px); closing-field shader uniforms (accent/rise/wave/spread) that repeat across pages
// or use a non-blue/purple hue off the homepage; more than one chromatic focal point per section (chromatic
// fills/strokes/shader accents and image fills not under a node named graded/graphite; 3+ chromatic siblings of one
// parent count as one set); spacing (gap/padding) off the 0,4,8,12,16,24,32,48,64,96,128,160 scale; desktop content edge != 96; section frame gaps not 128/160 (+-2); full-bleed background nodes overlapping another section's content; sibling rounded cards (3+) with unequal sizes or unequal horizontal/vertical gaps; brand casing ("Jovie" only: no JOVIE, no standalone jovie, no uppercase transform;
// mono/code text and CLI/URL tokens are exempt); fake 3D controls (buttons, toggles, tabs, chips, badges 20-72px tall
// with a linear-gradient fill, inner shadow, glass blur or highlight/bevel layer; an outer separation shadow is fine).
// Node names only identify headers, graded images and the homepage.
// pen.dev `execute` provides Get and Print as globals; ROOT is set as `globalThis.ROOT = ...` before pasting.
// rulebook:start (generated from canon/design-rulebook.jsonl; run pnpm design:rulebook:write)
const RULES = JSON.parse(`{
  "spacing": {"cite":"ASR-029","scale":[0,4,8,12,16,24,32,48,64,96,128,160]},
  "rhythm": {"cite":"ASR-029","gaps":[128,160,192],"tolerance":2},
  "edges": {"cite":"TASTE-14","left":96,"right":1344,"minRoot":1200,"tolerance":2},
  "headerLine": {"cite":"ASR-029","drift":1},
  "siblings": {"cite":"TASTE-14","min":3},
  "overlap": {"cite":"ASR-026"},
  "headings": {"cite":"TASTE-10, ASR-050","h2Size":40,"h2Lines":2,"h3Size":24,"h3Lines":3,"eyebrowSize":14,"eyebrowLines":1},
  "contrast": {"cite":"INV-019/text-aware-contrast","normal":4.5,"large":3,"largeSize":24},
  "colorFill": {"cite":"TASTE-05, ASR-054","chroma":40,"dot":24},
  "focalPoint": {"cite":"ASR-054","set":3},
  "closingField": {"cite":"TASTE-05","hueMin":200,"hueMax":300,"same":0.05},
  "gridLines": {"cite":"TASTE-13, ASR-049","lines":3},
  "strayLine": {"cite":"TASTE-13, ASR-051"},
  "mediaAspect": {"cite":"ASR-057","ratios":[2,2.4,1.7777777777777777],"tolerance":0.02,"minWidth":240},
  "flatControl": {"cite":"TASTE-23","minHeight":20,"maxHeight":72,"maxWidth":520},
  "sharedControl": {"cite":"TASTE-25"},
  "brandCasing": {"cite":"ASR-056"},
  "homeHeadline": {"cite":"ASR-055","text":"Make your work easy to find."}
}`);
// rulebook:end
const { ROOT: penRoot = [], Get: penGet, Print: penPrint } = globalThis;
const lum = h => {
  const c = [1, 3, 5]
    .map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const hex = f => {
  const v = typeof f === 'string' ? f : f && f.color;
  return typeof v === 'string' && /^#[0-9a-f]{6}/i.test(v)
    ? v.slice(0, 7)
    : null;
};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const chroma = h => Math.max(...rgb(h)) - Math.min(...rgb(h));
const hueOf = h => {
  const c = rgb(h).map(v => v / 255),
    mx = Math.max(...c),
    d = mx - Math.min(...c);
  if (!d) return 0;
  const k = c.indexOf(mx),
    x =
      k === 0
        ? ((c[1] - c[2]) / d) % 6
        : k === 1
          ? (c[2] - c[0]) / d + 2
          : (c[0] - c[1]) / d + 4;
  return (x * 60 + 360) % 360;
};
const okRatio = r =>
  RULES.mediaAspect.ratios.some(
    a => Math.abs(r - a) / a <= RULES.mediaAspect.tolerance
  );
// Every finding ends with the rulebook ids it breaks.
const report = (rule, message) => out.push(`${message} [${rule.cite}]`);
const out = [],
  cards = {},
  focal = {},
  gradedAt = [],
  thin = {},
  hdr = {},
  fields = [],
  bgAt = [],
  idAt = [],
  nameAt = [],
  boundsAt = [],
  nodeNames = new Map();
let homeFrame = false,
  h1 = '';
const secs = [],
  bleeds = [],
  body = [];
let section = 'root',
  page = 'root';
[].concat(penRoot).forEach(rootId =>
  penGet(
    rootId,
    (n, ctx) => {
      if (n.enabled === false) return ctx.skipChildren();
      const d = ctx.depth,
        b = ctx.bounds,
        f = []
          .concat(n.fill || [])
          .map(hex)
          .filter(Boolean);
      const at = `${n.name || n.id} (${n.id})`,
        bad = (rule, m) => report(rule, `${m}: ${at} in ${section}`);
      idAt[d] = n.id;
      boundsAt[d] = b;
      nodeNames.set(n.id, at);
      nameAt[d] = n.name || '';
      gradedAt[d] = gradedAt[d - 1] || /graded|graphite/i.test(n.name || '');
      if (d === 0) page = n.name || n.id;
      if (d > 0 && /header/i.test(nameAt[d - 1]))
        (hdr[idAt[d - 1]] = hdr[idAt[d - 1]] || []).push(b.y + b.height / 2);
      bgAt[d] = n.type !== 'text' && f.length ? f[0] : bgAt[d - 1] || '#000000';
      bgAt.length = d + 1;
      [n.gap].concat(n.padding || []).forEach(v => {
        if (typeof v === 'number' && !RULES.spacing.scale.includes(v))
          bad(RULES.spacing, `spacing ${v}px is off the scale`);
      });
      if (d === 1)
        secs.push({
          id: n.id,
          name: n.name || n.id,
          x: b.x,
          y: b.y,
          w: b.width,
          h: b.height,
          rootW: 0,
        });
      const rootW = ctx.rootBounds ? ctx.rootBounds.width : 1440;
      const full = b.width >= rootW - 1,
        hasMedia = []
          .concat(n.fill || [])
          .some(
            x =>
              x &&
              typeof x === 'object' &&
              /image|shader|mesh/i.test(x.type || '')
          );
      if (d >= 2 && full && hasMedia)
        bleeds.push({ id: n.id, sec: section, y: b.y, h: b.height });
      else if (d === 2 && !full && n.type !== 'text')
        body.push({
          sec: `${page}/${nameAt[1] || idAt[1]}`,
          id: n.id,
          x: b.x,
          y: b.y,
          w: b.width,
          h: b.height,
          rootW,
        });
      if (d === 1) section = `${page}/${n.name || n.id}`;
      // Flat controls (Tim 2026-12-05): buttons, toggles, tabs, chips and badges never fake 3D.
      // No linear-gradient fills, inner shadows, glass blur or highlight/bevel layers; an outer
      // shadow for separation is fine. Nodes named as a "don't"/"banned" example are exempt.
      if (
        n.type === 'frame' &&
        b &&
        b.height >= RULES.flatControl.minHeight &&
        b.height <= RULES.flatControl.maxHeight &&
        b.width <= RULES.flatControl.maxWidth &&
        !/\b(don'?t|never|banned)\b/i.test(n.name || '')
      ) {
        const kids = n.children || [],
          control =
            /(button|btn|cta|action|toggle|switch|segment|tab|chip|badge|pill)/i.test(
              n.name || ''
            ) || kids.some(k => k && k.type === 'text'),
          fx = [].concat(n.effect || []).filter(Boolean),
          depth3d = [
            []
              .concat(n.fill || [])
              .some(
                x =>
                  x &&
                  typeof x === 'object' &&
                  x.type === 'gradient' &&
                  x.gradientType !== 'radial'
              ) && 'gradient fill',
            fx.some(e => e.type === 'shadow' && e.shadowType === 'inner') &&
              'inner shadow',
            fx.some(e => e.type === 'background_blur') && 'glass blur',
            kids.some(k =>
              /(highlight|sheen|gloss|bevel|shine)/i.test((k && k.name) || '')
            ) && 'highlight layer',
          ].filter(Boolean);
        if (control && depth3d.length)
          bad(
            RULES.flatControl,
            `fake 3D control (${depth3d.join(', ')}): flat fills only, shadow just for separation`
          );
      }
      const name = n.name || '';
      const parent = boundsAt[d - 1];
      const thinAxis = Math.min(b.width, b.height) <= 1.5;
      const thinRectangle =
        n.type === 'rectangle' &&
        (thinAxis || Math.min(Number(n.width), Number(n.height)) <= 1.5);
      const strokeWidth = n.stroke?.thickness ?? 1;
      const rotation = Math.abs(Number(n.rotation) || 0) % 90;
      const diagonal =
        rotation > 1 && rotation < 89 && (thinRectangle || n.type === 'line');
      const isLine = n.type === 'line' || thinRectangle;
      if (isLine && Number(strokeWidth) <= 2) {
        if (diagonal || (n.type === 'line' && !thinAxis)) {
          bad(RULES.strayLine, 'Remove the thin diagonal line');
        } else if (
          parent &&
          b.height >= 80 &&
          b.height >= parent.height * 0.9 &&
          b.width <= 1.5
        ) {
          bad(RULES.strayLine, 'Remove the full-height vertical grid line');
        } else if (
          b.width >= 12 &&
          b.height <= 1.5 &&
          (/light.?streak|stray.?streak/i.test(name) ||
            []
              .concat(n.fill || [])
              .some(
                fill =>
                  fill?.type === 'gradient' && fill.gradientType !== 'radial'
              ))
        ) {
          bad(RULES.strayLine, 'Remove the stray horizontal light streak');
        }
      }
      if (
        nameAt.slice(0, d).some(name => /carousel/i.test(name)) &&
        /arrow|previous|next|chevron/i.test(name) &&
        b.width >= 6 &&
        Math.abs(b.width - b.height) <= 1 &&
        ((n.type === 'rectangle' && n.stroke && !n.fill) ||
          (n.type === 'text' && /^[□▢◻▫�]$/u.test(String(n.content).trim())))
      ) {
        bad(
          RULES.sharedControl,
          'Use the design system icon button instead of a hollow square for the carousel arrow'
        );
      }
      if (n.type === 'text') {
        const fs = n.fontSize || 0,
          lines = Math.round(b.height / (fs * (n.lineHeight || 1.2)));
        const txt = String(n.content || ''),
          caps = txt.length > 2 && txt === txt.toUpperCase();
        const H = RULES.headings;
        if (fs >= H.h2Size && lines > H.h2Lines)
          bad(H, `H1/H2 ${lines} lines (max ${H.h2Lines})`);
        else if (fs >= H.h3Size && fs < H.h2Size && lines > H.h3Lines)
          bad(H, `H3 ${lines} lines (max ${H.h3Lines})`);
        else if (
          fs <= H.eyebrowSize &&
          ((n.letterSpacing || 0) > 0 || caps) &&
          lines > H.eyebrowLines
        )
          bad(H, `eyebrow ${lines} lines (max ${H.eyebrowLines})`);
        const code = /mono|code/i.test(n.fontFamily || ''),
          cli =
            /[@/.:_]jovie|jovie[/.:_-]|jovie\s+(artist|profile|api|docs|mcp|init|skills?|login|auth|--)/i;
        if (
          !code &&
          !cli.test(txt) &&
          (/\bJOVIE\b/.test(txt) ||
            /(^|[^\w@/.:-])jovie(?![\w/.:-])/.test(txt) ||
            (/jovie/i.test(txt) && /upper/i.test(n.textTransform || '')))
        )
          bad(RULES.brandCasing, 'brand casing: write "Jovie"');
        const under = bgAt[d - 1] || '#000000',
          need =
            fs >= RULES.contrast.largeSize
              ? RULES.contrast.large
              : RULES.contrast.normal;
        if (f[0] && ratio(f[0], under) < need)
          bad(
            RULES.contrast,
            `contrast ${ratio(f[0], under).toFixed(2)} < ${need} (${f[0]} on ${under})`
          );
        return;
      }
      const line = Math.min(b.width, b.height) <= 1.5,
        dot = b.width <= RULES.colorFill.dot && b.height <= RULES.colorFill.dot;
      const stroke = n.stroke && hex(n.stroke.fill),
        u = n.fill && n.fill.uniforms;
      const image = []
        .concat(n.fill || [])
        .some(x => x && typeof x === 'object' && x.type === 'image');
      if (
        f
          .concat(stroke ? [stroke] : [])
          .some(c => chroma(c) > RULES.colorFill.chroma) ||
        (u && u.accent) ||
        (image && !gradedAt[d])
      )
        (focal[section] = focal[section] || []).push(idAt[d - 1]);
      f.forEach(c => {
        if (chroma(c) > RULES.colorFill.chroma && !dot && !line)
          bad(
            RULES.colorFill,
            `chromatic fill ${c} ${Math.round(b.width)}x${Math.round(b.height)}`
          );
      });
      if (n.stroke && n.stroke.dashPattern)
        bad(RULES.gridLines, 'dashed stroke pattern');
      const media = []
        .concat(n.fill || [])
        .some(
          x =>
            x &&
            typeof x === 'object' &&
            /image|shader|mesh/i.test(x.type || '')
        );
      if (
        media &&
        (n.stroke || (n.cornerRadius || 0) > 0) &&
        b.width >= RULES.mediaAspect.minWidth &&
        !okRatio(b.width / b.height)
      )
        bad(
          RULES.mediaAspect,
          `media aspect ${(b.width / b.height).toFixed(2)}:1 (use 2:1, 2.40:1, 16:9)`
        );
      if (u && u.accent && ('rise' in u || 'wave' in u || 'spread' in u))
        fields.push({
          page,
          accent: String(u.accent).toLowerCase(),
          rise: +u.rise || 0,
          wave: +u.wave || 0,
          spread: +u.spread || 0,
        });
      if (
        d > 1 &&
        !line &&
        !dot &&
        b.width >= 120 &&
        b.height >= 80 &&
        n.type === 'frame' &&
        n.cornerRadius
      )
        (cards[idAt[d - 1]] = cards[idAt[d - 1]] || []).push({
          x: b.x,
          y: b.y,
          w: b.width,
          h: b.height,
        });
      if (line && d > 1) {
        const p = idAt[d - 1],
          k = b.width >= b.height ? 'h' : 'v';
        (thin[p] = thin[p] || { h: 0, v: 0 })[k]++;
      }
    },
    { resolveVariables: true, resolveInstances: true }
  )
);
Object.keys(thin).forEach(p => {
  if (thin[p].h >= RULES.gridLines.lines || thin[p].v >= RULES.gridLines.lines)
    report(
      RULES.gridLines,
      `grid lines: ${thin[p].h} horizontal and ${thin[p].v} vertical thin lines in frame ${nodeNames.get(p) ?? p}`
    );
});
Object.keys(hdr).forEach(h => {
  const c = hdr[h],
    drift = Math.max(...c) - Math.min(...c);
  if (drift > RULES.headerLine.drift)
    report(
      RULES.headerLine,
      `header centre line drift ${drift.toFixed(1)}px in frame ${nodeNames.get(h) ?? h}`
    );
});
fields.forEach((a, i) => {
  const hue = /^#[0-9a-f]{6}$/.test(a.accent) ? hueOf(a.accent) : -1;
  if (
    hue >= 0 &&
    !/home/i.test(a.page) &&
    (hue < RULES.closingField.hueMin || hue > RULES.closingField.hueMax)
  )
    report(
      RULES.closingField,
      `closing field ${a.accent} on ${a.page} is not blue/purple`
    );
  fields.slice(i + 1).forEach(b => {
    if (
      a.page !== b.page &&
      a.accent === b.accent &&
      Math.abs(a.rise - b.rise) < RULES.closingField.same &&
      Math.abs(a.wave - b.wave) < RULES.closingField.same &&
      Math.abs(a.spread - b.spread) < RULES.closingField.same
    )
      report(
        RULES.closingField,
        `closing field repeats between ${a.page} and ${b.page}`
      );
  });
});
Object.keys(focal).forEach(s => {
  const by = {};
  focal[s].forEach(p => {
    by[p] = (by[p] || 0) + 1;
  });
  const groups = Object.keys(by).reduce(
    (t, p) => t + (by[p] >= RULES.focalPoint.set ? 1 : by[p]),
    0
  );
  if (groups > 1)
    report(
      RULES.focalPoint,
      `color focal points: ${groups} in ${s} (one focal point; a set of 3+ like siblings counts once)`
    );
});
Object.keys(cards).forEach(p => {
  const c = cards[p];
  if (c.length < RULES.siblings.min) return;
  const xs = [...new Set(c.map(r => Math.round(r.x)))].sort((a, b) => a - b),
    ys = [...new Set(c.map(r => Math.round(r.y)))].sort((a, b) => a - b);
  const gx = xs.length > 1 ? xs[1] - xs[0] - c[0].w : null,
    gy = ys.length > 1 ? ys[1] - ys[0] - c[0].h : null;
  if (gx !== null && gy !== null && Math.abs(gx - gy) > 1)
    report(
      RULES.siblings,
      `grid gap differs: ${Math.round(gx)}px horizontal vs ${Math.round(gy)}px vertical in frame ${nodeNames.get(p) ?? p}`
    );
  if (new Set(c.map(r => `${Math.round(r.w)}x${Math.round(r.h)}`)).size > 1)
    report(
      RULES.siblings,
      `bento cards differ in size in frame ${nodeNames.get(p) ?? p}`
    );
});
secs
  .sort((a, c) => a.y - c.y)
  .forEach((a, i) => {
    const nx = secs[i + 1];
    if (!nx) return;
    const gap = nx.y - (a.y + a.h);
    if (
      !RULES.rhythm.gaps.some(g => Math.abs(gap - g) <= RULES.rhythm.tolerance)
    )
      report(
        RULES.rhythm,
        `section rhythm ${Math.round(gap)}px between ${a.name} and ${nx.name} (use ${RULES.rhythm.gaps.join(', ')})`
      );
  });
body.forEach(r => {
  if (r.rootW >= RULES.edges.minRoot && r.x + r.w > RULES.edges.right + 1)
    report(
      RULES.edges,
      `content right edge ${Math.round(r.x + r.w)}px in ${r.sec} (max ${RULES.edges.right}): ${nodeNames.get(r.id)}`
    );
  if (
    r.rootW >= RULES.edges.minRoot &&
    Math.abs(r.x - RULES.edges.left) > RULES.edges.tolerance &&
    r.x > 0
  )
    report(
      RULES.edges,
      `content edge ${Math.round(r.x)}px in ${r.sec} (desktop edge is ${RULES.edges.left}): ${nodeNames.get(r.id)}`
    );
});
bleeds.forEach(f =>
  body.forEach(r => {
    if (
      r.sec !== f.sec &&
      r.y < f.y + f.h &&
      r.y + r.h > f.y &&
      r.y >=
        secs.find(
          q => `${page}/${q.name}` === r.sec || q.name === r.sec.split('/')[1]
        ).y
    )
      report(
        RULES.overlap,
        `background ${nodeNames.get(f.id)} overlaps content ${nodeNames.get(r.id)} of another section`
      );
  })
);
[].concat(penRoot).forEach(r =>
  penGet(r, (n, ctx) => {
    if (ctx.depth === 0 && /home/i.test(n.name || '')) homeFrame = true;
    if (
      homeFrame &&
      n.type === 'text' &&
      (n.fontSize || 0) >= 48 &&
      !h1 &&
      /sees you|easy to find|world|work/i.test(String(n.content || ''))
    ) {
      h1 = String(n.content).replace(/\s+/g, ' ').trim();
      if (h1 !== RULES.homeHeadline.text)
        report(
          RULES.homeHeadline,
          `homepage H1 is "${h1}" (must be "${RULES.homeHeadline.text}")`
        );
    }
  })
);
penPrint(out.length ? out.join('\n') : 'pen-marketing-lint: clean');

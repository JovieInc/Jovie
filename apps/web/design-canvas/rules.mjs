// Design rules a rendered screen must pass. Runs inside the page: no imports, plain data back.
export function checkScreen({ marketing, phone }) {
  const W = innerWidth;
  const H = innerHeight;
  const found = new Map();
  const add = (rule, el, note) => {
    const b = el.getBoundingClientRect();
    const f = found.get(rule) ?? { rule, count: 0, examples: [] };
    f.count += 1;
    if (f.examples.length < 4) {
      f.examples.push({
        text: `${note ?? ''} ${(el.textContent ?? '').trim().slice(0, 60)}`.trim(),
        box: [b.x, b.y, b.width, b.height].map(Math.round),
      });
    }
    found.set(rule, f);
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // Any CSS colour, oklch included, as [r, g, b, a].
  const rgba = value => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const chroma = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
  const lum = ([r, g, b]) => {
    const f = v => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const seen = el => {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    return (
      b.width > 0 &&
      b.height > 0 &&
      b.bottom > 0 &&
      b.top < Math.max(H, document.documentElement.scrollHeight) &&
      s.visibility !== 'hidden' &&
      el.checkVisibility({ opacityProperty: true }) &&
      !(b.width <= 1 && b.height <= 1)
    );
  };
  const ground = el => {
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none') return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0.98) return c;
      if (c[3] > 0.02) return null;
    }
    return [0, 0, 0, 1];
  };

  const all = [...document.querySelectorAll('body *')].filter(
    el =>
      !el.closest('.sb-wrapper, .sb-preparing-story, script, style') && seen(el)
  );
  if (document.documentElement.scrollWidth > W + 1) {
    add('Scrolls sideways', document.body);
  }

  const words = all
    .filter(el => el.matches('main h1, main h2, main h3, main p'))
    .map(el => el.getBoundingClientRect());
  for (const el of all) {
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim());

    if (own) {
      const text = el.textContent.trim();
      const size = Number.parseFloat(s.fontSize);
      if (size < 11) add('Text under 11px', el, `${size}px`);
      if (!marketing && !phone && size > 13 && size < 15 && text.length > 24) {
        add('App body text is not 12px', el, `${size}px`);
      }
      const ink = rgba(s.color);
      const chip = el.closest(
        '[data-entity-chip], [data-slot="badge"], .badge'
      );
      if (!chip && chroma(ink) > 46 && ink[3] > 0.4) {
        add('Coloured text', el, s.color);
      }
      if (s.textTransform === 'uppercase' && text.length > 2)
        add('Capital-letter label', el);
      const under = ground(el);
      if (under && ink[3] > 0.05) {
        const mixed = ink
          .slice(0, 3)
          .map((v, i) => v * ink[3] + under[i] * (1 - ink[3]));
        const [a, c] = [lum(mixed), lum(under)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (c + 0.05);
        const need = size >= 24 ? 3 : 4.5;
        const off = el.closest(
          '[disabled], [aria-disabled="true"], [aria-hidden="true"]'
        );
        if (!off && ratio < need)
          add('Text too faint to read', el, `${ratio.toFixed(1)} to 1`);
      }
      if (/^H[12]$/.test(el.tagName)) {
        const lines = Math.round(
          b.height / (Number.parseFloat(s.lineHeight) || size * 1.2)
        );
        if (lines > 2) add('Heading over two lines', el, `${lines} lines`);
      }
      if (
        s.overflow === 'hidden' &&
        s.textOverflow !== 'ellipsis' &&
        el.scrollWidth > el.clientWidth + 2
      ) {
        add('Text cut off', el);
      }
      if (
        marketing &&
        /\b(example|your name|lorem|placeholder)\b/i.test(text) &&
        text.length < 80
      ) {
        add('Stand-in words in marketing', el);
      }
      if (
        marketing &&
        /^[A-Z]{1,2}$/.test(text) &&
        Math.abs(b.width - b.height) < 4 &&
        b.width > 14
      ) {
        add('Initials instead of a photo', el);
      }
    }

    // Boxes and full-width lines: a divider must fade, a group needs no frame.
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(
      k =>
        Number.parseFloat(s[`border${k}Width`]) > 0 &&
        rgba(s[`border${k}Color`])[3] > 0.03 &&
        s[`border${k}Style`] !== 'none'
    );
    const control = el.matches(
      'button, a, input, textarea, select, kbd, [role="button"], [role="switch"], [role="checkbox"]'
    );
    if (!control && b.width > 180)
      if (sides.length === 4 && b.height > 40)
        add('Box with a drawn border', el);
      else if (
        (sides.length && sides.length < 4) ||
        (b.height > 0 && b.height <= 1.5 && rgba(s.backgroundColor)[3] > 0.03)
      )
        add('Hard divider line', el);
    if (
      el.matches('button, a') &&
      // On a phone profile the two buttons fill the row, one at each edge.
      !(phone && /profile/.test(location.search)) &&
      b.height > 24 &&
      rgba(s.backgroundColor)[3] > 0.05 &&
      words.some(
        w =>
          Math.abs(w.x - b.x) < 5 && b.y - w.bottom > -1 && b.y - w.bottom < 120
      )
    )
      add('Action button on the left', el);
    // Approve, Reject and Undo are last on their row, with no data beside them.
    if (/^(approve|reject|undo)$/i.test(control ? el.textContent.trim() : '')) {
      let row = el;
      while (row.offsetWidth < 280 && row !== document.body)
        row = row.parentElement;
      const r = row.getBoundingClientRect();
      for (const q of row.querySelectorAll('svg, img, time, small, span')) {
        const x = q.getBoundingClientRect();
        if (r.height < 96 && x.width && x.left > r.left + r.width * 0.6)
          if (!q.closest('button')) add('Data beside Approve and Reject', q);
      }
    }
    if (/inset/.test(s.boxShadow) && control)
      add('Button with an inner highlight', el);
    if (/gradient/.test(s.backgroundImage)) {
      const stops = (
        s.backgroundImage.match(
          /(rgba?|oklch|oklab|color|hsla?)\([^()]*\)|#[0-9a-f]{3,8}/gi
        ) ?? []
      )
        .map(rgba)
        .filter(c => c[3] > 0.05 && chroma(c) > 40)
        .map(([r, g, bl]) => {
          const m = Math.max(r, g, bl);
          const d = chroma([r, g, bl]);
          const h =
            m === r
              ? ((g - bl) / d + 6) % 6
              : m === g
                ? (bl - r) / d + 2
                : (r - g) / d + 4;
          return h * 60;
        });
      if (
        stops.some(
          h =>
            Math.min(Math.abs(h - stops[0]), 360 - Math.abs(h - stops[0])) > 35
        )
      ) {
        add('Two-colour gradient', el);
      }
    }
    if (el.tagName === 'IMG') {
      if (el.complete && !el.naturalWidth)
        add('Broken picture', el, el.getAttribute('src')?.slice(0, 80));
      const round =
        Number.parseFloat(s.borderTopLeftRadius) >=
          Math.min(b.width, b.height) / 2 - 1 ||
        s.borderTopLeftRadius === '50%';
      const person = el.closest(
        '[data-slot="avatar"], [class*="avatar" i], [data-testid*="avatar" i]'
      );
      if (round && b.width > 20 && !person)
        add('Round picture that is not a person', el);
    }
    if (
      el.matches('svg, img') &&
      el.closest('[data-brand-logo], [aria-label*="jovie" i], a[href="/"]') &&
      b.width < 200
    ) {
      const mid = b.x + b.width / 2;
      if (b.y < 80 && Math.abs(mid - W / 2) < W * 0.08)
        add('Logo at the top centre', el);
    }
    if (
      phone &&
      control &&
      !el.closest('p, li') &&
      (b.height < 24 || b.width < 24)
    ) {
      add('Tap target under 24px', el);
    }
  }
  const area = all.filter(
    el =>
      el.matches('img, svg, video, canvas') ||
      [...el.childNodes].some(n => n.nodeType === 3 && n.data.trim())
  );
  if (area.length < 4) add('Almost nothing on the screen', document.body);
  return [...found.values()].sort((a, b) => b.count - a.count);
}

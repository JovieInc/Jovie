// Functions passed to Playwright must be self-contained.
export function observeShifts() {
  const state =
    /** @type {Window & {lookShift?:number,lookMeasured?:boolean}} */ (window);
  state.lookShift = 0;
  // CLS uses the largest session (one second inactivity, five seconds max).
  let first = 0,
    last = 0,
    total = 0;
  function record(value, now) {
    if (now - last > 1000 || now - first >= 5000) {
      first = now;
      total = 0;
    }
    last = now;
    total += value;
    state.lookShift = Math.max(state.lookShift, total);
  }
  // WebKit has no LayoutShift entries. Estimate a lower bound from the
  // largest moving content box per frame. Ignore scroll and CSS transforms.
  if (!PerformanceObserver.supportedEntryTypes.includes('layout-shift')) {
    const prior = new WeakMap();
    let top = 0;
    function frame(now) {
      let largest = 0;
      for (const el of document.querySelectorAll(
        'h1,h2,h3,p,img,button,a,main,section,div'
      )) {
        const r = el.getBoundingClientRect();
        const prev = prior.get(el);
        prior.set(el, r);
        if (
          !prev ||
          top !== scrollY ||
          !r.width ||
          !r.height ||
          !prev.width ||
          !prev.height ||
          r.top >= innerHeight ||
          r.bottom <= 0
        )
          continue;
        const dx = Math.abs(prev.x - r.x),
          dy = Math.abs(prev.y - r.y);
        if (Math.max(dx, dy) < 3 || getComputedStyle(el).transform !== 'none')
          continue;
        const area = box =>
          Math.max(0, Math.min(box.right, innerWidth) - Math.max(box.left, 0)) *
          Math.max(0, Math.min(box.bottom, innerHeight) - Math.max(box.top, 0));
        const overlap = area({
          left: Math.max(prev.left, r.left),
          top: Math.max(prev.top, r.top),
          right: Math.min(prev.right, r.right),
          bottom: Math.min(prev.bottom, r.bottom),
        });
        const impact =
          (area(prev) + area(r) - overlap) / (innerWidth * innerHeight);
        largest = Math.max(
          largest,
          (impact * Math.max(dx, dy)) / Math.max(innerWidth, innerHeight)
        );
      }
      if (largest) record(largest, now);
      top = scrollY;
      if (!state.lookMeasured) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return;
  }
  new PerformanceObserver(list => {
    for (const entry of /** @type {(PerformanceEntry & {hadRecentInput:boolean,value:number})[]} */ (
      list.getEntries()
    )) {
      if (!entry.hadRecentInput) record(entry.value, entry.startTime);
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

export function measurePage({ over, open, buttonHeight, headerHeight }) {
  const state =
    /** @type {Window & {lookShift?:number,lookMeasured?:boolean}} */ (window);
  state.lookMeasured = true;
  const faults = [];
  const boxes = [];
  const links = [];
  const all = selector => [...document.querySelectorAll(selector)];
  const style = el => getComputedStyle(el);
  const rect = el => el.getBoundingClientRect();
  const visible = el =>
    rect(el).width > 1 &&
    rect(el).height > 1 &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  function label(el) {
    const parts = [];
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const siblings = [...e.parentElement.children].filter(
        s => s.localName === e.localName
      );
      parts.unshift(
        e.localName +
          (siblings.length > 1
            ? ':nth-of-type(' + (siblings.indexOf(e) + 1) + ')'
            : '')
      );
    }
    return parts.join('>') || 'body';
  }
  function report(rule, el, other = '') {
    faults.push({
      rule,
      element: label(el) + other,
      y: rect(el).top + scrollY,
    });
  }
  const body = document.body;
  const width = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > width + 1)
    report('sideways-scroll', body);
  if (state.lookShift > 0.02) report('layout-shift', body);
  const headings = all('h1,h2,h3,[data-eyebrow]');
  if (all('h1').length !== 1) report('h1-count', all('h1')[1] || body);
  for (const item of over) {
    const el = headings.find(
      h =>
        h.matches(item.role === 'eyebrow' ? '[data-eyebrow]' : item.role) &&
        h.textContent.replace(/\s+/g, ' ').trim() === item.text
    );
    report(item.role + '-lines', el || body);
  }
  for (const h of headings) {
    if (!visible(h) || !h.innerText.trim()) report('heading-hidden', h);
  }
  const controls =
    'button,[role="button"],a[data-variant],input,select,textarea';
  const header = [];
  for (const el of all('body *')) {
    if (!(el instanceof HTMLElement) || !visible(el)) continue;
    const r = rect(el),
      s = style(el);
    if (
      (r.left < -1 || r.right > width + 1) &&
      !el.parentElement.closest('[inert]')
    ) {
      let p = el.parentElement;
      while (p && p !== body && style(p).overflowX === 'visible')
        p = p.parentElement;
      if (!p || p === body) report('edge', el);
    }
    if (el.matches('img') && (!el.complete || !el.naturalWidth))
      report('image', el);
    if (el instanceof HTMLAnchorElement && el.hasAttribute('href'))
      links.push({ url: el.href, element: label(el), y: r.top });
    if (el.matches(controls)) {
      boxes.push({ el, r });
      if (
        el.matches('button,[role="button"],a[data-variant]') &&
        el.dataset.variant !== 'link'
      ) {
        const isHeader = el.closest('header');
        if (isHeader && el.innerText.trim()) header.push(el);
        const heights = el.innerText.trim()
          ? [buttonHeight, ...(isHeader ? [headerHeight] : [])]
          : [24, 28, 32, 36, 40, 44];
        const radius = v =>
          Number.parseFloat(v) * (v.endsWith('%') ? r.height / 100 : 1);
        if (
          !heights.some(h => Math.abs(h - r.height) < 1) ||
          [
            s.borderTopLeftRadius,
            s.borderTopRightRadius,
            s.borderBottomLeftRadius,
            s.borderBottomRightRadius,
          ].some(v => radius(v) < r.height / 2 - 0.5)
        )
          report('button', el);
      }
    }
    if (
      el.matches(
        'figure,[data-panel],[data-product-frame],.panel,[class*="ProductFrame"]'
      ) ||
      (parseFloat(s.borderTopWidth) > 0 && el.querySelector('img,video,canvas'))
    ) {
      const content = [...el.querySelectorAll('*')].filter(
        e =>
          visible(e) &&
          (e.matches('img,video,canvas,svg,button,input') ||
            [...e.childNodes].some(
              n => n.nodeType === 3 && n.textContent.trim()
            ))
      );
      if (
        content.length &&
        Math.max(...content.map(e => rect(e).bottom)) < r.top + r.height / 2
      )
        report('empty-frame', el);
    }
  }
  const metrics = e =>
    [rect(e).height, style(e).paddingLeft, style(e).paddingRight].join('/');
  if (header.length >= 2 && metrics(header[0]) !== metrics(header[1]))
    report('header-buttons', header[1]);
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (
      !n.textContent.trim() ||
      !(el instanceof HTMLElement) ||
      el.closest('script,style,noscript,template')
    )
      continue;
    const heading = el.closest('h1,h2,h3,[data-eyebrow]');
    const range = document.createRange();
    range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter(
      r => r.width > 0 && r.height > 0
    );
    if (
      !rects.length ||
      style(el).visibility !== 'visible' ||
      !el.checkVisibility({ opacityProperty: true })
    ) {
      if (heading && visible(heading)) report('heading-hidden', el);
      continue;
    }
    for (const r of rects) {
      let clipped = false;
      for (let p = el; p && p !== body; p = p.parentElement) {
        const s = style(p),
          b = rect(p);
        if (
          (s.overflowX !== 'visible' &&
            (r.left < b.left - 1 || r.right > b.right + 1)) ||
          (s.overflowY !== 'visible' &&
            (r.top < b.top - 2 || r.bottom > b.bottom + 2)) ||
          s.clipPath === 'inset(50%)'
        ) {
          if (
            heading ||
            s.textOverflow !== 'ellipsis' ||
            s.whiteSpace !== 'nowrap' ||
            r.bottom > b.bottom + 2
          )
            report(heading ? 'heading-clipped' : 'text-clipped', el);
          clipped = true;
          break;
        }
      }
      if (!clipped && !el.closest(controls)) boxes.push({ el, r });
    }
  }
  boxes.sort((a, b) => a.r.top - b.r.top);
  for (const [i, { el, r }] of boxes.entries()) {
    for (
      let j = i + 1;
      j < boxes.length && boxes[j].r.top < r.bottom - 2;
      j++
    ) {
      const b = boxes[j];
      if (el.contains(b.el) || b.el.contains(el)) continue;
      if (
        Math.min(r.right, b.r.right) - Math.max(r.left, b.r.left) > 2 &&
        Math.min(r.bottom, b.r.bottom) - Math.max(r.top, b.r.top) > 2
      )
        report('overlap', el, ' + ' + label(b.el));
    }
  }
  for (const [rule, pattern] of /** @type {const} */ ([
    ['staging-host', /staging\.jov\.ie/i],
    ['closed-copy', /\b(request access|private launch access)\b/i],
  ])) {
    if (rule === 'closed-copy' && !open) continue;
    const el = all('body *')
      .reverse()
      .find(
        e => e instanceof HTMLElement && visible(e) && pattern.test(e.innerText)
      );
    if (el || pattern.test(body.innerText)) report(rule, el || body);
  }
  const main = /** @type {HTMLElement} */ (
    document.querySelector('main,[role="main"]') || body
  );
  if (
    !main.innerText.trim() ||
    main.querySelector(
      '[data-empty-state],.empty-state,[data-state="empty"]'
    ) ||
    /^(nothing (here|to show)|no (results|content|releases|posts|items)( found)?|page not found|coming soon)\b/i.test(
      main.innerText.trim()
    )
  )
    report('empty-main', main);
  return { faults, links };
}

/**
 * Rendered rules: what a person would call wrong on sight, read from the page
 * as the browser drew it.
 *
 * Source checks read class names, so a bordered notice in a quiet sidebar or
 * a card full of zeros passes them. These rules read the drawn boxes and words
 * instead. One engine serves a drawing (any HTML page), a story and a live
 * screen, so a fault can be stopped before it is built:
 *
 *   readPage   runs in the browser and returns plain facts
 *   judgePage  turns the facts into faults, with no browser
 *
 * Tim's catches of 2026-12-25 and 26 are the evaluation set
 * (rendered-rules.replay.mjs).
 */

/** Each rule in the words of the written rule it checks. */
export const RULES = Object.freeze({
  'quiet-at-rest':
    'In the sidebar nothing has a border or a ring, and a row has no fill until you point at it (TASTE 23)',
  'row-menu-on-hover':
    'A row shows its menu button when you point at that row, never on every row at once (TASTE 23)',
  'empty-section':
    'A section with nothing in it is left out, or says what to do next (TASTE 27)',
  'mostly-empty-facts':
    'A number or fact we do not have is left out (TASTE 28)',
  'inside-words':
    'Words for our own machinery never reach a customer (TASTE 30)',
  'accent-hue':
    'Colour is blue, purple or pink; anything else is a status beside its word (TASTE 5, 7)',
});

const EMPTY_LINE =
  /^(?:no\b[^.!?]{0,40}|nothing\b[^.!?]{0,80}|none\b[^.!?]{0,20}|not (?:connected|set|available|added)[^.!?]{0,20}|empty)[.!]?$/i;
const EMPTY_VALUE =
  /^(?:0(?:%|\s+[\w-]+){0,3}|no\b.{0,40}|none\b.{0,20}|not\b.{0,30}|n\/a|unknown|[-–—])$/i;
/** Our own state and error words. Only screens a customer sees are read. */
const INSIDE_WORDS =
  /\b(?:attested|repair queue|rightsholders? observed|findings stay local|(?:signup )?checks are on hold|signal timed out|evidence class|presence (?:task|build)|building this artifact|golden[- ]path|idempoten\w+|undefined|\[object Object\]|NaN)\b/i;
/**
 * Runs inside the page: keep it free of outside names. Returns one record per
 * visible element, in document order.
 */
export function readPage() {
  const root = document.querySelector('#storybook-root') ?? document.body;
  const probe = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  });
  const colours = new Map();
  const rgba = value => {
    if (!colours.has(value)) {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = '#000';
      probe.fillStyle = value;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      colours.set(value, [r, g, b, a / 255]);
    }
    return colours.get(value);
  };
  const ids = new Map();
  const facts = [];
  const visit = (node, parent, seenThrough) => {
    const style = getComputedStyle(node);
    if (style.display === 'none') return;
    const opacity = seenThrough * Number(style.opacity);
    const box = node.getBoundingClientRect();
    const shown =
      style.visibility !== 'hidden' && box.width > 1 && box.height > 1;
    let id = parent;
    if (shown) {
      id = facts.length;
      ids.set(node, id);
      const px = name => Number.parseFloat(style[name]) || 0;
      const shadow = (style.boxShadow.match(/[a-z-]+\([^)]*\)/gi) ?? []).some(
        colour => rgba(colour)[3] > 0.02
      );
      const edge = ['Top', 'Right', 'Bottom', 'Left'].filter(
        side =>
          px(`border${side}Width`) > 0 &&
          rgba(style[`border${side}Color`])[3] > 0.02
      ).length;
      const text = [...node.childNodes]
        .filter(child => child.nodeType === Node.TEXT_NODE)
        .map(child => child.textContent.trim())
        .filter(Boolean)
        .join(' ');
      facts.push({
        id,
        parent,
        tag: node.localName,
        role: node.getAttribute('role') ?? '',
        name:
          node.getAttribute('data-testid') ??
          node.getAttribute('aria-label') ??
          '',
        x: box.x,
        y: box.y,
        w: box.width,
        h: box.height,
        fill: rgba(style.backgroundColor),
        picture:
          style.backgroundImage !== 'none' ||
          (/^(?:img|picture|video|canvas)$/.test(node.localName) &&
            style.position === 'absolute'),
        edge: edge >= 2,
        shadow,
        opacity,
        text,
        menu: node.getAttribute('aria-haspopup') === 'menu',
        acts: node.matches(
          'a[href], button, input, select, textarea, [role="button"]'
        ),
        field: node.matches(
          'input, textarea, select, [role="search"], [role="combobox"], [aria-keyshortcuts]'
        ),
        chosen: node.matches(
          '[aria-current]:not([aria-current="false"]), [aria-selected="true"], [aria-pressed="true"], [data-active="true"], [data-nav-highlighted="true"]'
        ),
        // A person, a cover or a service mark brings its own colour and shape.
        media: node.matches(
          'img, svg, svg *, video, canvas, picture, [role="img"], [data-avatar], [data-slot="avatar"]'
        ),
        status: node.matches(
          '[role="status"], [role="alert"], [data-tone], [data-status], [data-variant="destructive"]'
        ),
        sidebar: node.matches(
          'aside, nav, [data-sidebar], [data-dock-card], [data-app-shell-sidebar-mount]'
        ),
        layer: node.matches(
          '[role="dialog"], [role="menu"], [role="tooltip"], [role="listbox"]'
        ),
        row: node.matches(
          'tr, li, [role="row"], [role="listitem"], [data-row]'
        ),
      });
    }
    for (const child of node.children) visit(child, id, opacity);
  };
  visit(root, -1, 1);
  return facts;
}

const over = (top, under) =>
  [0, 1, 2].map(at => top[at] * top[3] + under[at] * (1 - top[3]));

/** @param {ReturnType<typeof readPage>} facts */
export function judgePage(facts) {
  const faults = [];
  const children = new Map(facts.map(fact => [fact.id, []]));
  const behind = new Map();
  for (const fact of facts) {
    children.get(fact.parent)?.push(fact);
    const under = behind.get(fact.parent) ?? [0, 0, 0];
    fact.under = under;
    behind.set(fact.id, over(fact.fill, under));
  }
  const up = fact => {
    const chain = [];
    for (let at = facts[fact.parent]; at; at = facts[at.parent]) chain.push(at);
    return chain;
  };
  const down = fact => {
    const all = [];
    const walk = at => {
      for (const child of children.get(at.id) ?? []) {
        all.push(child);
        walk(child);
      }
    };
    walk(fact);
    return all;
  };
  const words = fact =>
    [fact, ...down(fact)]
      .filter(at => at.text && at.opacity > 0.05)
      .map(at => at.text);
  const visibleFill = fact =>
    [0, 1, 2].some(
      at => Math.abs(behind.get(fact.id)[at] - fact.under[at]) >= 3
    );
  const label = fact =>
    (words(fact)[0] || fact.name || fact.tag).replace(/\s+/g, ' ').slice(0, 60);
  const add = (rule, fact, detail) =>
    faults.push({ rule, where: label(fact), detail });

  for (const fact of facts) {
    const above = up(fact);
    const inLayer = fact.layer || above.some(at => at.layer);
    const sidebar = [...above, fact].find(at => at.sidebar);

    // The nearest boxed notice or row, not each painted part inside it. What's
    // new is the one card there: a fill behind a picture is that card.
    const framed = fact.edge || fact.shadow;
    fact.pictureCard = [fact, ...down(fact)].some(at => at.picture);
    if (
      sidebar &&
      !inLayer &&
      fact.w >= 120 &&
      fact.h >= 28 &&
      fact.h <= 320 &&
      fact.opacity > 0.05 &&
      (framed ||
        (visibleFill(fact) &&
          !fact.pictureCard &&
          !above.some(
            at => at !== sidebar && at.h <= 320 && at.pictureCard
          ))) &&
      !fact.field &&
      !fact.chosen &&
      !above.some(at => at.field || at.chosen) &&
      !down(fact).some(at => at.field) &&
      !above.some(at => at.quietFault)
    ) {
      fact.quietFault = true;
      const paint = framed ? 'a border or a ring' : 'a fill';
      add('quiet-at-rest', fact, `${paint} before you point at it`);
    }

    const rows = (children.get(fact.id) ?? []).filter(child => child.row);
    if (rows.length >= 2) {
      const showing = rows.filter(row =>
        down(row).some(at => at.menu && at.opacity > 0.05 && at.w <= 48)
      );
      if (showing.length >= 2)
        add(
          'row-menu-on-hover',
          fact,
          `${showing.length} of ${rows.length} rows show a menu button at rest`
        );
    }

    const inside = down(fact);
    const lines = inside.filter(at => at.text && at.opacity > 0.05);
    if (
      lines.length >= 2 &&
      lines.length <= 3 &&
      !inLayer &&
      !EMPTY_LINE.test(lines[0].text) &&
      EMPTY_LINE.test(lines.at(-1).text) &&
      !inside.some(at => at.tag === 'dl' || (at.acts && at.text)) &&
      !fact.acts &&
      !above.some(at => at.emptyFault) &&
      !['dl', 'dt', 'dd', 'tr', 'td'].includes(fact.tag) &&
      !above.some(at => ['dl', 'tr', 'table'].includes(at.tag)) &&
      !(
        facts[fact.parent] &&
        down(facts[fact.parent]).filter(at => at.text).length === lines.length
      )
    ) {
      fact.emptyFault = true;
      add(
        'empty-section',
        fact,
        `"${lines.at(-1).text}" and nothing to do next`
      );
    }

    const machinery = fact.opacity > 0.05 && INSIDE_WORDS.exec(fact.text);
    if (machinery) add('inside-words', fact, `says "${machinery[0]}"`);

    if (fact.tag === 'dl') {
      const values = inside
        .filter(at => at.tag === 'dd')
        .map(at => words(at).join(' ').trim());
      const empty = values.filter(value => EMPTY_VALUE.test(value));
      if (values.length >= 3 && empty.length * 2 >= values.length)
        add(
          'mostly-empty-facts',
          fact,
          `${empty.length} of ${values.length} facts are empty`
        );
    }

    if (
      !fact.media &&
      !fact.status &&
      !above.some(at => at.media || at.status) &&
      fact.fill[3] > 0.5 &&
      fact.w * fact.h >= 200 &&
      fact.w > 12
    ) {
      const { hue, chroma } = hueOf(fact.fill);
      if (chroma > 60 && (hue < 195 || hue > 350))
        add('accent-hue', fact, `rgb(${fact.fill.slice(0, 3).join(', ')})`);
    }
  }
  return faults;
}

function hueOf([r, g, b]) {
  const high = Math.max(r, g, b);
  const chroma = high - Math.min(r, g, b);
  if (!chroma) return { hue: 0, chroma };
  const sector =
    high === r
      ? ((g - b) / chroma) % 6
      : high === g
        ? (b - r) / chroma + 2
        : (r - g) / chroma + 4;
  return { hue: (sector * 60 + 360) % 360, chroma };
}

/** A fault by name and place, so fixing one never makes room for another. */
export const faultKey = ({ rule, where }) => `${rule}: ${where}`;

/** Faults a screen has beyond the ones already recorded for it. */
export function newFaults(faults, known = []) {
  const left = [...known];
  return faults.filter(fault => {
    const at = left.indexOf(faultKey(fault));
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

export function faultMessage(screen, faults) {
  return [
    `${screen}: ${faults.length} design fault(s) a person would see`,
    ...faults.map(
      ({ rule, where, detail }) => `- ${where}: ${detail}. ${RULES[rule]}`
    ),
  ].join('\n');
}

/**
 * Static checks for docs/design-system/interface-rules.md. Computed styles,
 * dynamic class expressions and the lifetime of gestures are review concerns.
 */

const messages = {
  rawStylesheetEasing:
    'Use a canonical easing token in stylesheet motion declarations.',
  transitionAll: 'List the properties to transition. Avoid transition-all.',
  fixedViewportHeight: 'Use h-dvh for viewport height.',
  arbitraryZIndex: 'Use a class or token from the shared z-index scale.',
  persistentWillChange: 'Scope will-change to an active animation.',
  componentFontSmoothing: 'Set font smoothing on the document root.',
  nonDragSelection: 'Reserve select-none for a drag or gesture surface.',
  paragraphNeedsPretty: 'Use text-pretty for wrapping prose.',
  straightPunctuation:
    'Use typographic quotes, apostrophes and ellipses in UI copy.',
  lightSmallText: 'Use weights 100–300 only at 28px and above.',
  smallMobileInput: 'Use at least 16px for editable text on mobile.',
  nonAccentGradient:
    'Use one accent token fading to a surface, black or transparent.',
};

const accent = /^var\(--color-accent-(blue|purple|pink)\)(?:\s+\d+%)?$/;
const endpoint =
  /^(?:transparent|black|#000(?:000)?|var\(--(?:color-bg-(?:base|surface-[012])|app-shell-content-surface)\))(?:\s+\d+%)?$/;
const gradientFunction =
  /(?:linear|radial|conic)-gradient\(((?:[^()]|\([^()]*\))*)\)/gi;

function hasInvalidGradient(value) {
  const gradientCount = (
    value.match(/(?:linear|radial|conic)-gradient\(/gi) ?? []
  ).length;
  const gradients = [...value.replaceAll('_', ' ').matchAll(gradientFunction)];
  if (gradientCount !== gradients.length) return true;
  return gradients.some(([, args]) => {
    const stops = args.split(/,(?![^()]*\))/).map(stop => stop.trim());
    if (
      stops.length === 3 &&
      /^(?:to |circle\b|ellipse\b|at |from |[-\d.]+(?:deg|turn|rad)\b)/.test(
        stops[0]
      )
    ) {
      stops.shift();
    }
    return (
      stops.length !== 2 ||
      !stops.some(stop => accent.test(stop)) ||
      !stops.some(stop => endpoint.test(stop))
    );
  });
}

const sizePx = new Map([
  ['xs', 12],
  ['sm', 14],
  ['base', 16],
  ['lg', 18],
  ['xl', 20],
  ['2xl', 24],
  ['3xl', 30],
  ['4xl', 36],
  ['5xl', 48],
  ['6xl', 60],
  ['7xl', 72],
  ['8xl', 96],
  ['9xl', 128],
]);

function fontSize(value) {
  const [, size, unit] = /^(\d+(?:\.\d+)?)(px|rem)$/.exec(value ?? '') ?? [];
  return size === undefined
    ? undefined
    : Number(size) * (unit === 'rem' ? 16 : 1);
}

function literalCopy(node) {
  if (node.type === 'JSXText') return node.value;
  if (node.type !== 'JSXExpressionContainer') return '';
  const expression = node.expression;
  if (expression.type === 'Literal' && typeof expression.value === 'string')
    return expression.value;
  if (
    expression.type === 'TemplateLiteral' &&
    expression.expressions.length === 0
  ) {
    return expression.quasis[0].value.cooked ?? '';
  }
  return '';
}

function gradientUtilityStop(token) {
  const [, side, color] = /^(from|via|to)-(.+)$/.exec(token) ?? [];
  if (!color || /^\d+%$/.test(color)) return null;
  const value =
    color.startsWith('(') && color.endsWith(')')
      ? 'var(' + color.slice(1, -1) + ')'
      : color.replace(/^\[(.*)\]$/, '$1');
  return { side, value };
}

function hasInvalidGradientUtilities(classes) {
  const groups = new Map();
  for (const token of classes) {
    const matched =
      /^(.*:)?(!?(?:bg-(?:gradient|linear|radial|conic)(?:-|$)|(?:from|via|to)-).*)$/.exec(
        token
      );
    if (!matched) continue;
    const [, variant = '', utility] = matched;
    const group = groups.get(variant) ?? [];
    group.push(utility.replace(/^!/, '').replace(/!$/, ''));
    groups.set(variant, group);
  }
  return [...groups.values()].some(group => {
    const stops = group.map(gradientUtilityStop).filter(Boolean);
    if (stops.some(({ side }) => side === 'via')) return true;
    if (
      !group.some(token =>
        /^bg-(?:gradient-to-|linear-|radial(?:-|$)|conic(?:-|$))/.test(token)
      ) &&
      stops.length === 0
    )
      return false;
    return (
      stops.length !== 2 ||
      stops[0].side === stops[1].side ||
      !stops.some(({ value }) => accent.test(value)) ||
      !stops.some(({ value }) => endpoint.test(value))
    );
  });
}

function checkInterfaceRules(node, context, className, style, tag) {
  const opening = node.openingElement;
  const report = messageId => context.report({ node: opening, messageId });
  const classes = (className ?? '').split(/\s+/);
  const utilities = classes.map(token =>
    token.replace(/^(?:[\w@/-]+:)+/, '').replace(/^!|!$/g, '')
  );
  const base = classes.map(token => token.replace(/^!|!$/g, ''));
  if (
    utilities.includes('transition-all') ||
    /(?:^|,)\s*all\b/.test(
      style.get('transitionProperty') ?? style.get('transition') ?? ''
    )
  )
    report('transitionAll');
  if (utilities.includes('h-screen')) report('fixedViewportHeight');
  if (
    utilities.some(
      token =>
        /^-?z-\[[^\]]+\]$/.test(token) && !/var\(--(?:z|layer)-/.test(token)
    )
  )
    report('arbitraryZIndex');
  if (
    base.some(token => /^will-change-(?!auto$)/.test(token)) ||
    (style.has('willChange') && style.get('willChange') !== 'auto')
  )
    report('persistentWillChange');
  if (
    tag !== 'html' &&
    (utilities.some(token => /^(?:anti|subpixel-anti)aliased$/.test(token)) ||
      style.has('WebkitFontSmoothing') ||
      style.has('MozOsxFontSmoothing'))
  )
    report('componentFontSmoothing');

  const attributeNames = opening.attributes.map(
    attribute => attribute.name?.name
  );
  const hasDrag = ['draggable', 'onDrag', 'onDragStart', 'onPointerDown'].some(
    name => attributeNames.includes(name)
  );
  if (
    !hasDrag &&
    (utilities.includes('select-none') || style.get('userSelect') === 'none')
  )
    report('nonDragSelection');

  const prose = node.children.map(literalCopy).join(' ').trim();
  if (
    tag === 'p' &&
    className !== null &&
    prose.split(/\s+/).length >= 8 &&
    !utilities.some(token =>
      /^(?:text-pretty|truncate|sr-only|whitespace-nowrap|line-clamp-)/.test(
        token
      )
    ) &&
    style.get('textWrap') !== 'pretty'
  )
    report('paragraphNeedsPretty');

  if (!['code', 'pre', 'script', 'style'].includes(tag)) {
    const copyNodes = [
      ...node.children,
      ...opening.attributes
        .filter(attribute =>
          ['aria-label', 'alt', 'placeholder', 'title'].includes(
            attribute.name?.name
          )
        )
        .map(attribute => attribute.value)
        .filter(Boolean),
    ];
    for (const text of copyNodes) {
      const copy = text.type === 'Literal' ? text.value : literalCopy(text);
      if (
        typeof copy === 'string' &&
        /(?:\w'\w|"[^"\n]*[a-zA-Z][^"\n]*"|[a-zA-Z]\.{3}(?!\.))/.test(copy)
      ) {
        context.report({ node: text, messageId: 'straightPunctuation' });
      }
    }
  }

  const sizes = base.flatMap(token => {
    const value = /^text-([^/]+)(?:\/.+)?$/.exec(token)?.[1];
    const size = sizePx.get(value) ?? fontSize(value?.slice(1, -1));
    return size === undefined ? [] : [size];
  });
  const size =
    fontSize(style.get('fontSize')) ??
    (sizes.length === 1 ? sizes[0] : undefined);
  if (
    size !== undefined &&
    size < 28 &&
    (base.some(token =>
      /^font-(?:thin|extralight|light|\[[123]\d\d\])$/.test(token)
    ) ||
      /^[123]\d\d$/.test(style.get('fontWeight') ?? ''))
  )
    report('lightSmallText');

  const type = opening.attributes.find(
    attribute => attribute.name?.name === 'type'
  )?.value?.value;
  const editable =
    tag === 'textarea' ||
    (tag === 'input' &&
      (type === undefined
        ? !attributeNames.includes('type')
        : /^(text|search|tel|url|email|password|number)$/.test(type)));
  if (editable && size !== undefined && size < 16) report('smallMobileInput');

  if (
    classes.some(hasInvalidGradient) ||
    [...style.values()].some(hasInvalidGradient) ||
    hasInvalidGradientUtilities(classes)
  )
    report('nonAccentGradient');
}

module.exports = { checkInterfaceRules, hasInvalidGradient, messages };

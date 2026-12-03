/**
 * Human-readable text extraction for the copy gate and the anti-slop surface
 * scan. Kept free of extensionless imports so plain node can load it.
 */

const STRING_LITERAL = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
// Text between a tag's `>` and the next `<`, across lines. `=>` is an arrow,
// not a tag end. `{` and `}` end the run, so expressions are never copy.
const JSX_TEXT = /(?<!=)>([^<>{}]*[A-Za-z][^<>{}]*)</g;

/** Page and component JSX: hand-written copy outside any registered copy module. */
export const JSX_SURFACE = /^apps\/web\/(?:app|components)\/.*\.tsx$/;
const SURFACE_EXCLUDED = [
  /\.(?:test|spec|stories)\.tsx?$/,
  /(?:^|\/)(?:tests|__tests__|__mocks__)\//,
];

/** Register for a page/component JSX file, or undefined when not a gated surface. */
export function surfaceRegisterFor(
  path: string
): 'jovie-marketing' | 'jovie-product-ui' | undefined {
  if (!JSX_SURFACE.test(path) || SURFACE_EXCLUDED.some(re => re.test(path)))
    return undefined;
  return /^apps\/web\/app\/\(marketing\)\/|^apps\/web\/components\/marketing\//.test(
    path
  )
    ? 'jovie-marketing'
    : 'jovie-product-ui';
}

export interface ExtractedCopy {
  /** 1-based source lines the text spans. */
  readonly lines: readonly number[];
  readonly text: string;
}

function isCopy(text: string): boolean {
  const tokens = text.split(/\s+/);
  if (tokens.length < 2 || !/[A-Za-z]{2}/.test(text)) return false;
  // Class lists, paths, and identifiers are not copy.
  const codeLike =
    tokens.every(token => /^[a-z0-9:[\]/._#-]+$/.test(token)) &&
    /[-:/]/.test(text);
  return !codeLike && !/^(?:https?:|\/|@\/|\.\.?\/)/.test(text);
}

/** Human-readable text in one source line. ponytail: single-line strings only. */
export function extractCopy(line: string, path: string): string[] {
  if (/\.(md|mdx|txt)$/.test(path)) {
    const text = line.replace(/^\s*(?:#+|[-*>]|\d+\.)\s*/, '').trim();
    return /^(?:import|export|---|```|<\/?[A-Z])/.test(text) ||
      !/[A-Za-z]{2}/.test(text)
      ? []
      : [text];
  }
  const found: string[] = [];
  for (const match of line.matchAll(STRING_LITERAL)) found.push(match[2] ?? '');
  if (path.endsWith('.tsx'))
    for (const match of line.matchAll(JSX_TEXT)) found.push(match[1] ?? '');
  return found.map(text => text.trim()).filter(isCopy);
}

/**
 * Whole-file extraction: per-line strings and markdown as before, plus JSX
 * text that wraps over several lines (a <p> whose sentence sits on its own
 * line is invisible to a line-by-line scan).
 */
export function extractFileCopy(source: string, path: string): ExtractedCopy[] {
  const rows = source.split('\n');
  const out: ExtractedCopy[] = [];
  const seen = new Set<string>();
  const push = (lines: number[], text: string) => {
    const key = `${lines[0]}:${text}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ lines, text });
  };
  rows.forEach((row, index) => {
    for (const text of extractCopy(row, path)) push([index + 1], text);
  });
  if (path.endsWith('.tsx')) {
    for (const match of source.matchAll(JSX_TEXT)) {
      const body = match[1] ?? '';
      if (!body.includes('\n')) continue;
      const text = body.replace(/\s+/g, ' ').trim();
      if (!isCopy(text)) continue;
      const first = source.slice(0, (match.index ?? 0) + 1).split('\n').length;
      const span = body.split('\n').length;
      push(
        Array.from({ length: span }, (_, offset) => first + offset),
        text
      );
    }
  }
  return out;
}

/**
 * State applicability + story exercise checks for component certification (JOV-14425).
 */

export const STATES = Object.freeze([
  'loading',
  'empty',
  'error',
  'partial',
  'long-content',
  'offline',
  'permission-denied',
  'rtl-overflow',
]);

const STATE_STORY_RE = {
  loading: /^(loading|pending|skeleton)/i,
  empty: /^(empty|noData|zero)/i,
  error: /^(error|failed|failure)/i,
  partial: /^(partial|incomplete|sparse|missing)/i,
  'long-content': /^(long|overflow|many)/i,
  offline: /^(offline|disconnected)/i,
  'permission-denied':
    /^(permission|denied|restricted|forbidden|locked|gated|readOnly)/i,
  'rtl-overflow': /^(rtl|rightToLeft|arabic|hebrew)/i,
};

/** Props / type blocks only — ignore label maps like `offline: 'Update paused'`. */
function propsBlocksText(text) {
  const blocks = [];
  const blockRe = /(?:interface|type)\s+\w+[^{]*\{([\s\S]*?)\}/g;
  let m;
  while ((m = blockRe.exec(text))) blocks.push(m[1]);
  const inlinePropsRe = /\}\s*:\s*\{([^}]+)\}/g;
  while ((m = inlinePropsRe.exec(text))) blocks.push(m[1]);
  return blocks.join('\n');
}

/** Which states can this component reach? Derived from its source; waivers override. */
export function applicableStates(text, _fileName = 'x.tsx') {
  const props = propsBlocksText(text);
  const hasInput = /<(input|textarea|select)\b|<(Input|Textarea|Select)\b/.test(
    text
  );
  const loading =
    /\b(isLoading|isPending|isFetching|loading|pending)\s*\??\s*:\s*boolean/.test(
      props
    ) ||
    (/\b(Skeleton|skeleton)\b/.test(text) &&
      /\b(isLoading|loading|pending|isPending)\b/.test(text)) ||
    (/\b(useQuery|useSWR)\b/.test(text) &&
      /\b(isLoading|isPending|isFetching|status\s*===)/.test(text)) ||
    /\b<Suspense[\s>]/.test(text);
  const collectionSurface =
    /\b(items|rows|entries|links|releases|results)\s*(\??\s*:\s*|=\s*use\w*\()/i.test(
      text
    ) || /\b(items|rows|entries)\?\./.test(text);
  const empty =
    collectionSurface &&
    (/\b(length\s*===\s*0|\.length\s*[<>=]=?\s*0|isEmpty|emptyState)\b/i.test(
      text
    ) ||
      /\?\s*(<|\().{0,80}\b(empty|no\s+(items|results|data))\b/i.test(text));
  const errorish =
    /\b(isError|errorMessage|onError)\b/.test(text) ||
    (/\berror\s*\??\s*:/.test(text) && /\bif\s*\(\s*error\b/.test(text));
  const mutates = /\b(useMutation|onSubmit|useActionState)\b/.test(text);
  const textual =
    /\b(title|name|label|description|subtitle|message)\s*(\??\s*:|=)/.test(
      text
    );
  const optionalProps = (text.match(/\w+\?:/g) ?? []).length;
  const offline =
    /\b(isOffline|offline)\s*\??\s*:\s*boolean/.test(props) ||
    /\bnavigator\.onLine\b/.test(text) ||
    /\bonLine\s*===\s*false\b/.test(text) ||
    /data-state=["']offline["']/.test(text);
  const permission =
    /\b(canEdit|isOwner|isAdmin|entitlement|permissionDenied|readOnly)\s*\??\s*:\s*boolean/.test(
      props
    ) ||
    /\b(permission|gated|locked|upgrade|plan)\s*\??\s*:\s*boolean/i.test(props);
  return {
    loading,
    empty,
    error: errorish || mutates,
    partial: optionalProps >= 2 && textual,
    'long-content': textual,
    offline,
    'permission-denied': permission,
    'rtl-overflow': textual || hasInput,
  };
}

export function storyExportNames(storySource) {
  const names = [];
  for (const m of storySource.matchAll(/export\s+const\s+([A-Za-z0-9_]+)/g))
    names.push(m[1]);
  for (const m of storySource.matchAll(/export\s*\{([^}]+)\}/g))
    for (const part of m[1].split(','))
      names.push(
        part
          .trim()
          .split(/\s+as\s+/)
          .pop()
      );
  return names.filter(Boolean);
}

const STATE_DATA_ATTR = {
  loading: 'loading',
  empty: 'empty',
  error: 'error',
  partial: 'partial',
  'long-content': 'long',
  offline: 'offline',
  'permission-denied': 'permission-restricted',
  'rtl-overflow': 'rtl',
};

/** Story args / data-state / jovie.states — not Tailwind or comments alone (JOV-14425). */
export function storyExercisesState(storySource, state) {
  const text = storySource ?? '';
  const names = storyExportNames(text);
  if (names.some(n => STATE_STORY_RE[state].test(n))) return true;
  const attr = STATE_DATA_ATTR[state];
  if (attr && new RegExp(`data-state=["']${attr}["']`).test(text)) return true;
  if (
    new RegExp(
      `jovie\\s*:\\s*\\{[^}]*states\\s*:\\s*\\[[^\\]]*['"]${state}['"]`
    ).test(text)
  )
    return true;
  const argHints = {
    loading: ['isLoading', 'loading', 'pending', 'isPending'],
    empty: ['empty', 'items', 'rows'],
    error: ['error', 'isError'],
    offline: ['offline', 'isOffline'],
    'permission-denied': ['canEdit', 'isOwner', 'gated', 'readOnly'],
  }[state];
  if (argHints) {
    for (const key of argHints) {
      if (
        new RegExp(`\\bargs\\s*:\\s*\\{[^}]*\\b${key}\\b`, 's').test(text) ||
        new RegExp(`\\b${key}\\s*:\\s*(true|false|null|\\[)`).test(text)
      )
        return true;
    }
  }
  return false;
}

export function statesCovered(storySource) {
  const covered = {};
  for (const state of STATES)
    covered[state] = storyExercisesState(storySource, state);
  return covered;
}

/**
 * Deterministic check of the customer changelog editorial overlay
 * (apps/web/data/customer-changelog-editorial.json) against the published
 * CHANGELOG.md. See docs/CHANGELOG_PUBLICATION.md ("Headlines").
 */
import {
  headlineProblems,
  isDeveloperOnlyCopy,
  normalizeChangelogAudience,
  splitHeadline,
} from './changelog-filter-rules.mjs';
import { extractDailyReceipts } from './daily-changelog.mjs';

export const HEADLINE_WINDOW_DAYS = 30;

function publishedEntries(markdown, migrations) {
  const entries = [];
  for (const receipt of extractDailyReceipts(markdown)) {
    const date = receipt.window?.key;
    if (!date || !Array.isArray(receipt.stories)) continue;
    for (const story of receipt.stories) {
      const migrated = (migrations?.entries ?? []).find(
        candidate =>
          candidate.releaseKey === date &&
          (story.id
            ? candidate.storyId === story.id
            : Array.isArray(story.sourceIds) &&
              candidate.sourceIds.length === story.sourceIds.length &&
              candidate.sourceIds.every(id => story.sourceIds.includes(id)))
      );
      const entryId = story.entryId ?? migrated?.entryId;
      if (entryId)
        entries.push({
          entryId,
          date,
          summary: story.summary,
          audience: normalizeChangelogAudience(story.audience),
        });
    }
  }
  return entries;
}

/**
 * Check the editorial overlay against the published changelog:
 * - every overlay key is a published entry id;
 * - every overlay entry is well formed;
 * - every entry published in the newest HEADLINE_WINDOW_DAYS days has a
 *   headline: an overlay headline, a withdrawal, or a compliant split.
 * The window ends at the newest published date, so the result depends only
 * on the two files, never on the clock.
 */
export function checkEditorialOverlay({ markdown, overlay, migrations }) {
  const errors = [];
  if (overlay?.schema !== 'customer-changelog-editorial/v1')
    errors.push('overlay schema must be customer-changelog-editorial/v1');
  const edits = overlay?.entries ?? {};
  const entries = publishedEntries(markdown, migrations);
  const known = new Set(entries.map(entry => entry.entryId));

  for (const [entryId, edit] of Object.entries(edits)) {
    if (!known.has(entryId))
      errors.push(
        `${entryId}: not a published entry id. Use the entryId from the daily receipt in CHANGELOG.md.`
      );
    if (edit?.hide === true) {
      if (!edit.reason)
        errors.push(`${entryId}: a hidden entry needs a reason.`);
      if (
        edit.headline ||
        edit.lead ||
        edit.media ||
        edit.fallback ||
        edit.audience
      )
        errors.push(`${entryId}: a hidden entry carries only its reason.`);
      continue;
    }
    if (!edit?.headline) {
      errors.push(`${entryId}: needs a headline or hide: true.`);
      continue;
    }
    if (
      edit.audience !== undefined &&
      !['artists', 'developers'].includes(edit.audience)
    )
      errors.push(`${entryId}: audience must be "artists" or "developers".`);
    for (const problem of headlineProblems(edit.headline))
      errors.push(`${entryId}: headline "${edit.headline}" ${problem}.`);
    if (edit.lead !== undefined && !/^[\p{Lu}\p{N}]/u.test(edit.lead))
      errors.push(`${entryId}: lead must start with a capital letter.`);
    if (
      edit.media !== undefined &&
      !/^\/images\/changelog\//.test(edit.media?.src ?? '')
    )
      errors.push(`${entryId}: media src must live under /images/changelog/.`);
  }

  const newest = entries
    .map(entry => entry.date)
    .sort()
    .at(-1);
  if (newest) {
    const cutoff = new Date(
      Date.parse(`${newest}T00:00:00Z`) - HEADLINE_WINDOW_DAYS * 86_400_000
    )
      .toISOString()
      .slice(0, 10);
    for (const entry of entries) {
      if (entry.date < cutoff || edits[entry.entryId]) continue;
      const split = splitHeadline(entry.summary);
      const problems = split
        ? [
            ...headlineProblems(split.headline),
            ...(/^[\p{Lu}\p{N}"“]/u.test(split.explanation)
              ? []
              : ['is followed by a lowercase explanation']),
          ]
        : [
            'is missing: the approved copy has no "Headline: explanation" split',
          ];
      if (problems.length)
        errors.push(
          `${entry.entryId} (${entry.date}): headline ${problems.join('; ')}. Add a headline for it to apps/web/data/customer-changelog-editorial.json.`
        );
    }
  }
  return { errors, checked: entries.length };
}

/** Diagnose a publication plan with the same rules used by source CI. */
export function publicationEditorialFindings({ content, overlay, migrations }) {
  return checkEditorialOverlay({ markdown: content, overlay, migrations })
    .errors;
}

const AREA_LABEL_MAX_WORDS = 3;

/**
 * Headline and lead as /changelog renders one approved sentence: the same
 * split, area-label rule and overlay precedence as resolveEntryCopy in
 * apps/web/lib/customer-changelog-copy.ts.
 */
export function renderEntryCopy(summary, edit) {
  const text = String(summary ?? '').trim();
  const split = splitHeadline(text);
  const valid = split && split.headline.length <= 140;
  const explanation = valid
    ? split.explanation.charAt(0).toUpperCase() + split.explanation.slice(1)
    : '';
  if (edit?.headline)
    return {
      headline: edit.headline,
      lead: edit.lead ?? (explanation || text),
    };
  if (!valid) return { headline: text, lead: '' };
  const areaLabel =
    split.headline.split(/\s+/).length <= AREA_LABEL_MAX_WORDS &&
    /^\p{Ll}/u.test(split.explanation);
  return areaLabel
    ? { headline: text, lead: '' }
    : { headline: split.headline, lead: explanation };
}

/**
 * Every entry rendered for `audience` ("artists" by default, matching /changelog;
 * pass "developers" for /developers or "all" for both), newest first.
 */
export function renderedCustomerEntries({
  markdown,
  overlay,
  migrations,
  audience = 'artists',
}) {
  const edits = overlay?.entries ?? {};
  return publishedEntries(markdown, migrations)
    .filter(entry => {
      const edit = edits[entry.entryId];
      if (edit?.hide === true) return false;
      const resolved =
        edit?.audience ??
        entry.audience ??
        (isDeveloperOnlyCopy(entry.summary) ? 'developers' : 'artists');
      return audience === 'all' || resolved === audience;
    })
    .map(entry => {
      const edit = edits[entry.entryId];
      const resolvedAudience =
        edit?.audience ??
        entry.audience ??
        (isDeveloperOnlyCopy(entry.summary) ? 'developers' : 'artists');
      return {
        id: entry.entryId,
        date: entry.date,
        audience: resolvedAudience,
        ...renderEntryCopy(entry.summary, edit),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Freeze pre-card receipts by identity, including backdated publications in the check. */
export function checkChangelogPictures({
  markdown,
  migrations,
  overlay,
  legacyIds,
  exists,
}) {
  const legacy = new Set(legacyIds);
  const errors = [];
  for (const { entryId } of publishedEntries(markdown, migrations)) {
    const edit = overlay?.entries?.[entryId];
    if (edit?.hide || (legacy.has(entryId) && !edit?.media && !edit?.fallback))
      continue;
    const image = edit?.media;
    if (!image && edit?.fallback === 'sidebar-announcement') continue;
    if (
      image?.kind === 'image' &&
      !edit.fallback &&
      /^\/images\/changelog\/[a-z0-9][a-z0-9/_-]*\.(?:png|jpg|webp|avif)$/.test(
        image.src
      ) &&
      typeof image.alt === 'string' &&
      image.alt.trim() &&
      exists(image.src)
    )
      continue;
    errors.push(
      `${entryId}: add an existing changelog image with alt text or set fallback to "sidebar-announcement".`
    );
  }
  return errors;
}

const productFaces = new Set(['Inter', 'Satoshi Variable']);

/** Chromium reports the actual glyph sources, including mixed fallback runs. */
export function assertChangelogFonts(fonts) {
  if (
    !fonts.length ||
    fonts.some(
      font =>
        !font.isCustomFont ||
        !productFaces.has(font.familyName) ||
        !(font.glyphCount > 0)
    )
  ) {
    throw new Error(
      'Missing or fallback changelog fonts: ' + JSON.stringify(fonts)
    );
  }
}

export function isChangelogCapture(src, sha256, captures) {
  // The sole pre-check picture retained unchanged. Replacements need proof.
  if (
    src === '/images/changelog/private-artist-match.webp' &&
    sha256 ===
      'd40758da00fbd94fcdde9de5ee331cfdd2713aa014c5b1d03d24dd5bc7c6805d'
  )
    return true;
  const capture = captures[src];
  return (
    capture?.sha256 === sha256 &&
    Array.isArray(capture.fonts) &&
    capture.fonts.length > 0 &&
    capture.fonts.every(face => productFaces.has(face))
  );
}

import { APP_ROUTES } from '@/constants/routes';

export interface WelcomeMessageParams {
  readonly displayName: string;
  readonly outcome?: string | null;
  readonly hasMultipleReleases?: boolean;
  readonly workReason?: 'access' | 'role' | 'no_release';
  readonly release?: { readonly id: string; readonly title: string } | null;
}

/** Persisted creator text stays text; only our action becomes a link. */
function inlineText(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\\`*_{}[\]()<>#!|]/g, '\\$&');
}

/** A continuation of saved setup, with one action the product can perform. */
export function buildWelcomeMessage({
  displayName,
  outcome,
  release,
  hasMultipleReleases,
  workReason,
}: WelcomeMessageParams): string {
  const name = inlineText(displayName.trim().split(/\s+/)[0] || 'there');
  const lines = [`Welcome to Jovie, ${name}. Your saved conversation is here.`];
  if (outcome?.trim()) lines.push(`Your goal: ${inlineText(outcome)}.`);

  if (release) {
    lines.push(
      `Start with “${inlineText(release.title)}” from your work. Add an angle, preview the copy, then save a private promotion draft.`,
      `[Draft a promotion](${APP_ROUTES.LIBRARY}?promotion=${encodeURIComponent(release.id)})`
    );
  } else if (hasMultipleReleases) {
    lines.push(
      'Choose the release you want to work on, then select Draft Private Promotion from its menu. You can preview and edit the copy before saving it privately.',
      `[Choose a release to promote](${APP_ROUTES.LIBRARY}?preset=releases)`
    );
  } else {
    lines.push(
      workReason === 'access'
        ? 'Open your work to continue with this profile. Your goal and conversation stay here.'
        : workReason === 'role'
          ? 'Open your work to add your source or save a first idea. Your goal and conversation stay here.'
          : 'There isn’t an available release for a promotion draft yet. Open your work to add a source or save an idea; your goal and conversation stay here.',
      `[Open your work](${APP_ROUTES.LIBRARY})`
    );
  }

  return lines.join('\n\n');
}

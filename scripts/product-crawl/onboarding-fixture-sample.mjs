const PAGE = 'apps/web/app/(dynamic)/renders/onboarding/[surface]/page.tsx';

/** Read the first admitted state from the guarded onboarding fixture page.
 * @param {(path: string) => string | null} read
 */
export function onboardingFixtureSample(read) {
  const state = read(PAGE)?.match(
    /ONBOARDING_RENDER_STATES\s*=\s*\[\s*'([^']+)'/
  )?.[1];
  return state
    ? { target: `/renders/onboarding/${state}`, source: PAGE }
    : null;
}

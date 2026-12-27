const router = {
  push: (url: string) => location.assign(url),
  replace: (url: string) => location.replace(url),
  back: () => history.back(),
  prefetch: () => {},
};
export const useRouter = () => router;
const params = new URLSearchParams(location.search);
export const useSearchParams = () => params;
export const usePathname = () => location.pathname;
export const track = () => {};
export const page = track;
export const recordOnboardingUpgradeOfferDecision = track;
export const identify = track;
export const useFeatureFlag = () => false;

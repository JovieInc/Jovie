import type { CommonDropdownItem } from '@jovie/ui';
import { APP_ROUTES } from '@/constants/routes';
import type { AnalyticsRange } from '@/types/analytics';

export function buildAnalyticsActions(
  empty: boolean,
  change?: (range: AnalyticsRange) => void
) {
  const actions: CommonDropdownItem[] = [];
  if (change) {
    for (const days of [7, 30] as const)
      actions.push({
        type: 'action',
        id: 'range-' + days,
        label: days + ' Days',
        onClick: () => change(days === 7 ? '7d' : '30d'),
      });
  }
  if (empty)
    actions.push({
      type: 'action',
      id: 'share',
      label: 'Share Your Profile',
      onClick: () => window.location.assign(APP_ROUTES.CHAT_PROFILE_PANEL),
    });
  return actions;
}

import * as Sentry from '@sentry/nextjs';

export function countExpectedState(
  name: 'tasks.plan_locked' | 'admin.step_up_required' | 'musicfetch.disabled'
): void {
  try {
    Sentry.metrics.count(name, 1);
  } catch {
    // Telemetry must never change the access decision or vendor fallback.
  }
}

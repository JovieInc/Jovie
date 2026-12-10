/** Expected plan denials cross server-action boundaries as serializable data. */
export interface EntitlementDenied {
  readonly status: 'locked';
  readonly code: 'TASKS_WORKSPACE_LOCKED' | 'RELEASE_PLAN_LOCKED';
}

export type EntitlementActionResult<T> = T | EntitlementDenied;

export function isEntitlementDenied(
  value: unknown
): value is EntitlementDenied {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    value.status === 'locked' &&
    'code' in value &&
    (value.code === 'TASKS_WORKSPACE_LOCKED' ||
      value.code === 'RELEASE_PLAN_LOCKED')
  );
}

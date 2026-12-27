import registry from './stream-registry.json';
import type { NoticePurpose } from './templates/billing-identity';

export const NOTICE_START = Date.parse('2026-12-27T03:00:00Z');

// Compare the original event (or anniversary due time), including on replay.
export function noticeEnabled(purpose: NoticePurpose, at: Date) {
  return (
    registry.purposes[purpose] === 'active' &&
    at.getTime() >= NOTICE_START &&
    at.getTime() <= Date.now()
  );
}

export { classifyIntent, isDeterministicIntent } from './classifier';
export { routeIntent, routeTextIntent } from './handlers/router';
export type { CRUDResult, HandlerContext } from './handlers/types';
export { INTENT_PATTERNS } from './registry';
export {
  type DetectedIntent,
  IntentCategory,
  type IntentPattern,
} from './types';

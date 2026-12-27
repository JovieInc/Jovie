/**
 * CRUD Handler Types
 * Interfaces for deterministic intent handlers.
 */

import type { DetectedIntent } from '../types';

export interface HandlerContext {
  /** Clerk user ID */
  clerkUserId: string;
  /** Profile ID (may be null for free users without a profile) */
  profileId: string | null;
}

export interface CRUDResult {
  success: boolean;
  /** Human-readable response message to stream back to the user */
  message: string;
  /** Optional structured data for the client (e.g., updated profile fields) */
  data?: Record<string, unknown>;
  /**
   * A step the text alone can't finish. `propose_*` needs a confirmation card:
   * web chat hands the turn to the tool that shows it, and mobile hands off to
   * the web. So `message` must never say the step is done or under way.
   */
  clientAction?: string;
}

export interface CRUDHandler {
  handle(intent: DetectedIntent, context: HandlerContext): Promise<CRUDResult>;
}

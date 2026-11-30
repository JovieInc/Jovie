export type RequirementDecision = 'local' | 'research' | 'discovery';
export interface ResearchRequirements {
  readonly schema: 'jovie-research-requirements/v1';
  readonly decision: RequirementDecision;
  readonly external: boolean;
  readonly recent: boolean;
  readonly social: boolean;
  readonly official: boolean;
  readonly rationale: string;
}
export interface RequirementRequest {
  readonly query: string;
  readonly localOnly?: boolean;
  readonly social?: boolean;
  readonly freshness?: 'live' | 'day' | 'week' | 'month' | 'evergreen';
  readonly requirements?: Partial<ResearchRequirements>;
}
export const REQUIREMENTS_SCHEMA: 'jovie-research-requirements/v1';
export function classifyTaskRequirements(input?: {
  text?: string;
}): ResearchRequirements;
export function resolveRequirements(
  request: RequirementRequest
): ResearchRequirements;
export function requirementsKey(requirements: ResearchRequirements): string;

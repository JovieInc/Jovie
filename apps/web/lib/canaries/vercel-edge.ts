/**
 * Classify responses that Vercel's edge answered before our app ran.
 *
 * Dec 11 2026: the jovie project's managed `bot_protection` rule moved from
 * log to challenge. Every probe from a runner or agent then got HTTP 429 from
 * the Vercel Security Checkpoint. Probes reported a bare "HTTP 429", the P0
 * runbook pointed at a paused project, and agents on three providers spent
 * days treating it as an app outage. A response the edge answered is a
 * platform-config fact, so name it as one and point at the runbook.
 *
 * Pure: give it a status, headers and (optionally) a body.
 */

export const VERCEL_PLATFORM_RUNBOOK =
  'docs/agents/vercel-platform.md' as const;

export type VercelEdgeBlockKind =
  | 'vercel-security-checkpoint'
  | 'vercel-firewall-deny'
  | 'vercel-deployment-protection';

export interface VercelEdgeBlock {
  readonly kind: VercelEdgeBlockKind;
  readonly statusCode: number;
  /** Short, stable evidence strings (header names and body markers). */
  readonly evidence: readonly string[];
  /** One line for a receipt, issue title or log. */
  readonly detail: string;
}

export interface VercelEdgeResponseInput {
  readonly status: number;
  readonly headers:
    | Headers
    | Readonly<Record<string, string | null | undefined>>;
  readonly body?: string;
}

const CHECKPOINT_BODY_MARKERS = [
  'Vercel Security Checkpoint',
  'Failed to verify your browser',
] as const;

const PROTECTION_BODY_MARKERS = [
  'Authentication Required',
  'vercel.com/sso-api',
  '_vercel_sso_nonce',
] as const;

function readHeader(
  headers: VercelEdgeResponseInput['headers'],
  name: string
): string | null {
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name);
  }
  const record = headers as Readonly<Record<string, string | null | undefined>>;
  const key = Object.keys(record).find(k => k.toLowerCase() === name);
  const value = key ? record[key] : undefined;
  return value ?? null;
}

function bodyMarkers(
  body: string | undefined,
  markers: readonly string[]
): string[] {
  if (!body) return [];
  // The checkpoint page is ~25 KB; markers sit in <title> and early markup.
  const head = body.slice(0, 64_000);
  return markers.filter(marker => head.includes(marker));
}

/**
 * Returns the edge block, or null when the app itself produced the response.
 */
export function classifyVercelEdgeResponse(
  input: VercelEdgeResponseInput
): VercelEdgeBlock | null {
  const mitigated = readHeader(input.headers, 'x-vercel-mitigated')
    ?.trim()
    .toLowerCase();
  const challengeToken = readHeader(input.headers, 'x-vercel-challenge-token');
  const checkpointMarkers = bodyMarkers(input.body, CHECKPOINT_BODY_MARKERS);

  if (mitigated === 'deny') {
    return {
      kind: 'vercel-firewall-deny',
      statusCode: input.status,
      evidence: ['x-vercel-mitigated: deny'],
      detail: `Vercel Firewall denied the request (HTTP ${input.status}); a firewall rule, not the app. Read live firewall config first: ${VERCEL_PLATFORM_RUNBOOK}`,
    };
  }

  if (
    mitigated === 'challenge' ||
    challengeToken !== null ||
    checkpointMarkers.length > 0
  ) {
    const evidence = [
      ...(mitigated === 'challenge' ? ['x-vercel-mitigated: challenge'] : []),
      ...(challengeToken !== null ? ['x-vercel-challenge-token'] : []),
      ...checkpointMarkers.map(marker => `body: ${marker}`),
    ];
    return {
      kind: 'vercel-security-checkpoint',
      statusCode: input.status,
      evidence,
      detail: `Vercel Security Checkpoint challenged the probe (HTTP ${input.status}); edge bot protection, not an app outage. Read live firewall config first: ${VERCEL_PLATFORM_RUNBOOK}`,
    };
  }

  if (input.status === 401) {
    const protection = bodyMarkers(input.body, PROTECTION_BODY_MARKERS);
    if (protection.length > 0) {
      return {
        kind: 'vercel-deployment-protection',
        statusCode: input.status,
        evidence: protection.map(marker => `body: ${marker}`),
        detail: `Vercel Deployment Protection asked for sign-in (HTTP 401); use Protection Bypass for Automation, not app auth. See ${VERCEL_PLATFORM_RUNBOOK}`,
      };
    }
  }

  return null;
}

export interface CanaryHttpRead {
  readonly status: number;
  readonly body: string;
  readonly finalUrl: string;
  readonly location: string | null;
}

/**
 * Reads canary responses and remembers, since the last `take()`, the first edge
 * block and whether any request got no answer, so a sequential runner can tag
 * the step it belongs to.
 */
export function createEdgeAwareReader(): {
  read: (pending: Promise<Response>) => Promise<CanaryHttpRead>;
  take: () => { block: VercelEdgeBlock | null; unanswered: boolean };
} {
  let block: VercelEdgeBlock | null = null;
  let unanswered = false;
  return {
    read: async pending => {
      let response: Response;
      let body: string;
      try {
        response = await pending;
        body = await response.text();
      } catch (error) {
        unanswered = true;
        throw error;
      }
      const edge = classifyVercelEdgeResponse({
        status: response.status,
        headers: response.headers,
        body,
      });
      if (edge && !block) block = edge;
      return {
        status: response.status,
        body,
        finalUrl: response.url,
        location: response.headers.get('location'),
      };
    },
    take: () => {
      const taken = { block, unanswered };
      block = null;
      unanswered = false;
      return taken;
    },
  };
}

interface StepEvaluationLike {
  readonly ok: boolean;
  readonly statusCode?: number;
  readonly detail?: string;
  readonly evidence: readonly string[];
}

/** A failed step the edge answered reports the edge, not the app symptom. */
export function withEdgeBlock<T extends StepEvaluationLike>(
  evaluation: T,
  edge: VercelEdgeBlock | null
): T & { readonly edgeBlock?: VercelEdgeBlockKind } {
  if (evaluation.ok || !edge) return evaluation;
  return {
    ...evaluation,
    statusCode: edge.statusCode,
    detail: edge.detail,
    evidence: [...edge.evidence, ...evaluation.evidence],
    edgeBlock: edge.kind,
  };
}

/** Receipt-summary suffix that names an edge block, or '' when none. */
export function edgeBlockSuffix(kind: VercelEdgeBlockKind | undefined): string {
  if (!kind) return '';
  return ` | edge: ${kind} (Vercel answered, not the app; see ${VERCEL_PLATFORM_RUNBOOK})`;
}

/**
 * PR-less agent intake for the single merge-queue writer (JOV-18432).
 *
 * Agents and swarm workers call submitToMergeQueue with a pushed branch and
 * metadata only. They must not create, edit, merge, or enqueue GitHub PRs
 * directly. The configured backend owns publication through main.
 *
 * Today's default backend still opens a GitHub PR and enrolls the native merge
 * queue. A later direct-to-main backend can replace it without changing callers.
 */

const LINEAR_ID = /^[A-Z]+-\d+$/;
const RISK = new Set(['low', 'medium', 'high']);

/**
 * @typedef {{
 *   branch: string,
 *   repository?: string,
 *   title?: string,
 *   body?: string,
 *   metadata: {
 *     linearIssueId: string,
 *     builderModel?: string,
 *     risk?: string,
 *   },
 * }} MergeQueueIntakeRequest
 */

/**
 * @typedef {{
 *   backend: string,
 *   changeId: string,
 *   prUrl?: string,
 *   prNumber?: number,
 * }} MergeQueueIntakeReceipt
 */

/** @typedef {(request: MergeQueueIntakeRequest) => Promise<MergeQueueIntakeReceipt>} MergeQueueWriterBackend */

/**
 * GitHub PR publication step used by {@link createGithubPrMergeQueueBackend}.
 * @typedef {(request: MergeQueueIntakeRequest) => Promise<{ prUrl?: string, prNumber?: number }>} GithubPrPublisher
 */

/**
 * @param {unknown} value
 * @returns {MergeQueueIntakeRequest}
 */
export function parseIntakeRequest(value) {
  if (!value || typeof value !== 'object') {
    throw new Error('merge-queue-intake: expected a JSON object');
  }
  const raw = /** @type {Record<string, unknown>} */ (value);
  const branch = String(raw.branch ?? '').trim();
  if (!branch) throw new Error('merge-queue-intake: branch is required');
  const metadataRaw = raw.metadata;
  if (!metadataRaw || typeof metadataRaw !== 'object') {
    throw new Error('merge-queue-intake: metadata object is required');
  }
  const metadata = /** @type {Record<string, unknown>} */ (metadataRaw);
  const linearIssueId = String(metadata.linearIssueId ?? '').trim();
  if (!LINEAR_ID.test(linearIssueId)) {
    throw new Error(
      'merge-queue-intake: metadata.linearIssueId must look like JOV-123'
    );
  }
  const risk = metadata.risk == null ? 'medium' : String(metadata.risk).trim();
  if (!RISK.has(risk)) {
    throw new Error(
      'merge-queue-intake: metadata.risk must be low, medium, or high'
    );
  }
  return {
    branch,
    repository: raw.repository == null ? undefined : String(raw.repository),
    title: raw.title == null ? undefined : String(raw.title),
    body: raw.body == null ? undefined : String(raw.body),
    metadata: {
      linearIssueId,
      builderModel:
        metadata.builderModel == null
          ? undefined
          : String(metadata.builderModel).trim(),
      risk,
    },
  };
}

/**
 * @param {MergeQueueIntakeRequest} request
 */
export function intakeChangeId(request) {
  const repo = request.repository ?? 'JovieInc/Jovie';
  return `${repo}@${request.branch}`;
}

/**
 * @param {GithubPrPublisher} publish
 */
export function createGithubPrMergeQueueBackend(publish) {
  if (typeof publish !== 'function') {
    throw new Error('github-pr backend requires a publish function');
  }
  return async request => {
    const receipt = await publish(request);
    return {
      backend: 'github-pr-merge-queue',
      changeId: intakeChangeId(request),
      prUrl: receipt.prUrl,
      prNumber: receipt.prNumber,
    };
  };
}

/**
 * @param {MergeQueueIntakeRequest} request
 * @param {MergeQueueWriterBackend} backend
 * @returns {Promise<MergeQueueIntakeReceipt>}
 */
export async function submitToMergeQueue(request, backend) {
  const parsed = parseIntakeRequest(request);
  return backend(parsed);
}

/** Switch criteria before replacing the GitHub PR backend (documented on JOV-18432). */
export const DIRECT_MAIN_WRITER_SWITCH_CRITERIA = Object.freeze({
  mergeGroupFailureRateBelowThresholdDays: 7,
  /** Share of merge_group runs that fail; tune with Fleet when measuring. */
  mergeGroupFailureRateMax: 0.15,
  bisectProvenOnRealFailures: true,
  crossFamilyReviewGateIssue: 'JOV-18433',
});

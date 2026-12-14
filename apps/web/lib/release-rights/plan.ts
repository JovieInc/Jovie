const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

interface Face {
  readonly id: string;
  readonly name: string;
  readonly acceptedAt: number | null;
}

interface SceneVersion {
  readonly assetId: string;
  readonly faceIds: readonly string[];
}

interface Scene {
  readonly id: string;
  readonly original: SceneVersion;
  readonly replacement?: SceneVersion;
}

interface ReleaseRightsReview {
  /** Server-recorded epoch milliseconds when the approval window opened. */
  readonly requestedAt: number;
  readonly faces: readonly Face[];
  readonly scenes: readonly Scene[];
}

type SceneDecision =
  | {
      readonly sceneId: string;
      readonly action: 'original' | 'swap';
      readonly assetId: string;
    }
  | { readonly sceneId: string; readonly action: 'hold' | 'remove' };

export function planReleaseRights(review: ReleaseRightsReview, now: number) {
  if (!Number.isFinite(review.requestedAt) || !Number.isFinite(now)) {
    throw new RangeError(
      'Release rights require a valid request time and clock'
    );
  }

  const deadline = review.requestedAt + THREE_DAYS_MS;
  const expired = now >= deadline;
  const approved = review.faces.filter(
    ({ acceptedAt }) =>
      acceptedAt !== null &&
      acceptedAt >= review.requestedAt &&
      acceptedAt <= now &&
      acceptedAt < deadline
  );
  const approvedIds = new Set(approved.map(({ id }) => id));
  const unapproved = review.faces.filter(({ id }) => !approvedIds.has(id));
  const isApproved = ({ faceIds }: SceneVersion) =>
    faceIds.every(id => approvedIds.has(id));

  const scenes = review.scenes.map<SceneDecision>(
    ({ id, original, replacement }) => {
      if (isApproved(original)) {
        return { sceneId: id, action: 'original', assetId: original.assetId };
      }
      if (!expired) {
        return { sceneId: id, action: 'hold' };
      }
      if (replacement && isApproved(replacement)) {
        return { sceneId: id, action: 'swap', assetId: replacement.assetId };
      }
      return { sceneId: id, action: 'remove' };
    }
  );

  // Publish only a complete, nonempty cut. A partial cut during review is
  // preview information and must not be handed to the publisher.
  const assets = scenes.flatMap(decision =>
    'assetId' in decision ? [decision.assetId] : []
  );
  const publishableAssetIds =
    scenes.some(({ action }) => action === 'hold') || assets.length === 0
      ? null
      : assets;

  return { approved, unapproved, deadline, scenes, publishableAssetIds };
}

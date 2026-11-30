import capacity from '../../../../../ops/registry/capacity.json' with {
  type: 'json',
};
import { buildDesignTasteJuryConsensus } from '../design-taste-jury/jury.ts';
import { type DefectFinding, isBlockingFinding } from './checklist.ts';
import { type DefectVisionTransport, reviewImage } from './review-image.ts';

const families = capacity.modelFamilies.families;
const sonnet = families['anthropic:sonnet'];
const sol = families['openai:sol'];

export const VISUAL_JURY_MODELS = [
  `${sonnet.gatewayPrefix}${sonnet.latest}`,
  `${sol.gatewayPrefix}${sol.latest}`,
] as const;

function sameDefect(left: DefectFinding, right: DefectFinding): boolean {
  if (left.category !== right.category) return false;
  if (left.finding.toLowerCase() === right.finding.toLowerCase()) return true;
  if (!left.bbox || !right.bbox) return false;
  const [x, y, width, height] = left.bbox;
  const [otherX, otherY, otherWidth, otherHeight] = right.bbox;
  const overlapWidth = Math.max(
    0,
    Math.min(x + width, otherX + otherWidth) - Math.max(x, otherX)
  );
  const overlapHeight = Math.max(
    0,
    Math.min(y + height, otherY + otherHeight) - Math.max(y, otherY)
  );
  const smallerArea = Math.min(width * height, otherWidth * otherHeight);
  return smallerArea > 0 && overlapWidth * overlapHeight >= smallerArea / 2;
}

export async function reviewWithVisualJury(
  path: string,
  transport: DefectVisionTransport
): Promise<DefectFinding[]> {
  const [firstReview, secondReview] = await Promise.allSettled([
    reviewImage(path, { model: VISUAL_JURY_MODELS[0], transport }),
    reviewImage(path, { model: VISUAL_JURY_MODELS[1], transport }),
  ]);
  if (firstReview.status === 'rejected') throw firstReview.reason;
  if (secondReview.status === 'rejected') throw secondReview.reason;
  const first = firstReview.value;
  const second = secondReview.value;
  const groups: [DefectFinding | undefined, DefectFinding?][] = first.map(
    finding => [finding]
  );
  const paired = new Set<number>();
  for (const finding of second) {
    const match = first.findIndex(
      (candidate, index) => !paired.has(index) && sameDefect(candidate, finding)
    );
    if (match < 0) {
      groups.push([undefined, finding]);
    } else {
      groups[match][1] = finding;
      paired.add(match);
    }
  }
  const verdicts = VISUAL_JURY_MODELS.map((model, index) => ({
    jurorId: model,
    modelLabel: model,
    findings: groups.flatMap((group, id) => {
      const finding = group[index];
      return finding
        ? [
            {
              id: String(id),
              summary: finding.finding,
              disposition: 'ship' as const,
              rank: 1,
              objective: true,
            },
          ]
        : [];
    }),
  }));
  const consensus = buildDesignTasteJuryConsensus({
    runId: path,
    surfaceId: path,
    verdicts,
  });
  return consensus.findings.flatMap(({ id, jurorIds }) => {
    const group = groups[Number(id)];
    const severe = group.find(finding => finding && isBlockingFinding(finding));
    if (severe) return [severe];
    return jurorIds.length === 2 && group[0] ? [group[0]] : [];
  });
}

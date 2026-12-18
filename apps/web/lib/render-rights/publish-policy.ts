type ConstraintStatus = 'cleared' | 'blocked' | 'unchecked';

/** An acceptance verified by the release or collaboration service. */
export interface RightsApproval {
  kind: 'talent-release' | 'collaborator-signoff';
  personId: string;
  pieceRevisionId: string;
  platform: string;
  acceptedAtMs: number;
}

interface PublishRightsInput {
  pieceRevisionId: string;
  platform: string;
  evaluatedAtMs: number;
  constraints: {
    platform: ConstraintStatus;
    piece: ConstraintStatus;
  };
  /** Findings for the exact output being published, including any replacements. */
  footage: {
    faceInventoryComplete: boolean;
    realFaces: readonly { personId: string | null }[];
    containsGeneratedFootage: boolean;
    generatedFootageDisclosed: boolean;
  };
  /** Contributors whose shared media appears in this output. */
  requiredCollaboratorIds: readonly string[];
  approvals: readonly RightsApproval[];
}

type PublishBlock =
  | { reason: 'platform-constraints' | 'piece-constraints' }
  | { reason: 'incomplete-face-inventory' | 'generated-footage-undisclosed' }
  | { reason: 'missing-talent-release'; personId: string }
  | { reason: 'missing-collaborator-approval'; personId: string };

/** Evaluate a concrete output using trusted findings and current approvals. */
export function evaluatePublishRights(
  input: PublishRightsInput
): PublishBlock[] {
  const blocks: PublishBlock[] = [];
  if (input.constraints.platform !== 'cleared') {
    blocks.push({ reason: 'platform-constraints' });
  }
  if (input.constraints.piece !== 'cleared') {
    blocks.push({ reason: 'piece-constraints' });
  }

  const { footage } = input;
  if (
    !footage.faceInventoryComplete ||
    footage.realFaces.some(face => !face.personId)
  ) {
    blocks.push({ reason: 'incomplete-face-inventory' });
  }
  if (footage.containsGeneratedFootage && !footage.generatedFootageDisclosed) {
    blocks.push({ reason: 'generated-footage-undisclosed' });
  }

  const releases = new Set<string>();
  const signoffs = new Set<string>();
  for (const approval of input.approvals) {
    if (
      approval.pieceRevisionId !== input.pieceRevisionId ||
      approval.platform !== input.platform ||
      !Number.isFinite(approval.acceptedAtMs) ||
      !(approval.acceptedAtMs <= input.evaluatedAtMs)
    ) {
      continue;
    }
    if (approval.kind === 'talent-release') {
      releases.add(approval.personId);
    } else if (approval.kind === 'collaborator-signoff') {
      signoffs.add(approval.personId);
    }
  }

  for (const personId of new Set(
    footage.realFaces.map(face => face.personId)
  )) {
    if (personId && !releases.has(personId)) {
      blocks.push({ reason: 'missing-talent-release', personId });
    }
  }
  for (const personId of new Set(input.requiredCollaboratorIds)) {
    if (!releases.has(personId) && !signoffs.has(personId)) {
      blocks.push({ reason: 'missing-collaborator-approval', personId });
    }
  }

  return blocks;
}

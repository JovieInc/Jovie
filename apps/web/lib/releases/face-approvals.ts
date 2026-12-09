export interface FaceApprovals {
  approved: string[];
  unapproved: string[];
}

const maxLabels = 100;
const maxLabelLength = 120;
export const faceApprovalsInputLimit = maxLabels * (maxLabelLength + 1);

export function getFaceApprovalsError({ approved, unapproved }: FaceApprovals) {
  if (approved.length > maxLabels || unapproved.length > maxLabels) {
    return 'Enter up to 100 face labels per list.';
  }

  const labels = [...approved, ...unapproved];
  if (labels.some(label => !label || label.length > maxLabelLength)) {
    return 'Enter 1 to 120 characters per face label.';
  }

  if (
    new Set(labels.map(label => label.toLowerCase())).size !== labels.length
  ) {
    return 'Give each face a unique label across both lists.';
  }

  return null;
}

export const emptyFaceApprovals: FaceApprovals = {
  approved: [],
  unapproved: [],
};

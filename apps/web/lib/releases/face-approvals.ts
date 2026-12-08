import { z } from 'zod';

const faceLabels = z.array(z.string().trim().min(1).max(120)).max(100);

export const faceApprovalsSchema = z
  .object({
    approved: faceLabels,
    unapproved: faceLabels,
  })
  .refine(({ approved, unapproved }) => {
    const labels = [...approved, ...unapproved];
    return (
      new Set(labels.map(label => label.toLowerCase())).size === labels.length
    );
  }, 'Give each face a unique label across both lists.');

export type FaceApprovals = z.infer<typeof faceApprovalsSchema>;

export const emptyFaceApprovals: FaceApprovals = {
  approved: [],
  unapproved: [],
};

/** Representative JOV-16823 pen-draft approval body (Linear issue description). */
export const PEN_DRAFT_JOV16823_BODY = [
  '![chat-pitch-cards](https://uploads.linear.app/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png)',
  '',
  '<linear-image>{"src":"https://uploads.linear.app/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png","alt":"chat-pitch-cards","width":1440,"height":900}</linear-image>',
  '',
  'Drafted by https://github.com/JovieInc/Jovie/actions/runs/123456789',
].join('\n');

/**
 * The upload URL shape Linear really returns: workspace, file and version ids,
 * with a short-lived signature. The invented `asset/` shape above let the
 * proxy ship while every real image rendered as a link (JOV-12600).
 */
export const LINEAR_REAL_UPLOAD_PATH =
  '6941bf52-85b0-49b3-87cc-d4a3308b48bb/af86cb3b-55c9-49a5-a4fa-76e548d72d74/80639503-7bfc-4ecf-8965-4d369d5d9389';
export const PEN_DRAFT_REAL_UPLOAD_BODY = [
  `![homepage](https://uploads.linear.app/${LINEAR_REAL_UPLOAD_PATH}?signature=synthetic)`,
  '',
  'Accept the draft, or say what to change.',
].join('\n');

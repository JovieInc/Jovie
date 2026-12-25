/** The four retargeting placements every creative package renders. */
export const RETARGETING_LAYOUTS = [
  { key: 'square', width: 1080, height: 1080 },
  { key: 'portrait', width: 1080, height: 1350 },
  { key: 'story', width: 1080, height: 1920 },
  { key: 'landscape', width: 1200, height: 628 },
] as const;

export type RetargetingLayout = (typeof RETARGETING_LAYOUTS)[number];
export type RetargetingLayoutKey = RetargetingLayout['key'];

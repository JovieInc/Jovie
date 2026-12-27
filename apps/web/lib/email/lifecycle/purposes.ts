export const notes = [
  'founder-live',
  'founder-code',
  'founder-checkout',
  'founder-paid',
] as const;
export type Note = (typeof notes)[number];
export type Purpose = Note | 'confirm' | 'checkout' | 'share' | 'week' | 'fan';
export function isNote(id: Purpose): id is Note {
  return id.startsWith('founder-');
}
export function needsLine(id: Note) {
  return id === 'founder-live' || id === 'founder-paid';
}

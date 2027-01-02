import { serializeEntity } from '@/lib/chat/tokens';
import { fixForRow } from '@/lib/presence-loop/adapter';
import { platformName } from '@/lib/presence-loop/health';
import type { ProfilesWorkspaceData, ProfileWorkspaceRow } from './data';

/**
 * Draft for "Chat about this" on a Profiles row.
 *
 * The selected creator profile travels as an `@profile:<id>[name]` entity
 * token: the composer shows it as a chip and the server resolves the id
 * against the signed-in creator's own data. Internal ids and machine context
 * never appear as text the user reads.
 */
export function connectionChatDraft(
  row: ProfileWorkspaceRow,
  data: Pick<ProfilesWorkspaceData, 'profileId' | 'artist'>
): string {
  const chip = profileChip(data);
  if (row.rowType === 'surface' && row.kind === 'jovie') return chip;
  return `${chip} ${connectionAsk(row, data.artist.name)}`;
}

/** The artist as a chip, for a request that already names its own target. */
function profileChip(
  data: Pick<ProfilesWorkspaceData, 'profileId' | 'artist'>
): string {
  return serializeEntity({
    kind: 'profile',
    id: data.profileId,
    label: data.artist.name,
  });
}

/** A fix names its own target and link, so it only needs the artist chip. */
export function profileFixDraft(
  row: ProfileWorkspaceRow,
  data: Pick<ProfilesWorkspaceData, 'profileId' | 'artist'>,
  field?: string
): string {
  const fixTask = field ? undefined : fixForRow(row, 'personal')?.agentTask;
  if (fixTask) return `${profileChip(data)} ${fixTask}`;
  const task = field
    ? `Review the observed ${field}. Draft a fix for my approval without publishing any changes.`
    : 'Check what can be corrected on this public profile and draft the changes for my approval.';
  return `${connectionChatDraft(row, data)} ${task}`;
}

function connectionAsk(row: ProfileWorkspaceRow, artistName: string): string {
  // A streaming row is labelled with the artist's own name, which the chip
  // already says. "My Spotify" is what the artist would call it.
  const sameAsArtist =
    row.label.trim().toLowerCase() === artistName.trim().toLowerCase();
  const name =
    sameAsArtist && row.rowType === 'surface'
      ? platformName(row.platform)
      : row.label;
  const where = readableUrl(row.url) ?? row.handle?.trim();
  const shown =
    where && where.toLowerCase() !== row.label.trim().toLowerCase()
      ? ` (${where})`
      : '';
  return `Help me with my ${name}${shown}.`;
}

/** Public link as a person reads it: no scheme, no trailing slash. */
function readableUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.host.replace(/^www\./, '')}${path}`;
  } catch {
    return null;
  }
}

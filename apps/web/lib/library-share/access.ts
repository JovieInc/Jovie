import 'server-only';

import { hasLibraryShareDropCookieFor } from './access-cookie';
import { getLibraryShareDropByToken } from './service';

/** True when this visitor may see the drop: no passphrase, or one proven. */
export async function hasLibraryShareDropAccess(
  token: string
): Promise<boolean> {
  const record = await getLibraryShareDropByToken(token);
  if (!record) return false;
  const { passphraseHash } = record.drop;
  return (
    passphraseHash === null ||
    (await hasLibraryShareDropCookieFor(token, passphraseHash))
  );
}

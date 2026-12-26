import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { tipAudience } from '@/lib/db/schema/tip-audience';
import { verifyUnsubscribeToken } from '@/lib/email/unsubscribe-token';
import { captureError } from '@/lib/error-tracking';
import { publicArtist } from '@/lib/html/email-artist';
import { ask, done, oldLink, retry } from '@/lib/html/email-message';

export const runtime = 'nodejs';

function recipient(request: Request) {
  const token = new URL(request.url).searchParams.get('token');
  return token && verifyUnsubscribeToken(token);
}

export async function GET(request: Request) {
  const email = recipient(request);
  if (!email) return oldLink();
  const artist = await tipArtist(email);
  return ask(
    artist
      ? `What ${artist.name} sends people who paid`
      : 'What artists send people who paid',
    artist
  );
}

export async function POST(request: Request) {
  const email = recipient(request);
  if (!email) return oldLink();
  try {
    await db
      .update(tipAudience)
      .set({ unsubscribed: true, updatedAt: new Date() })
      .where(eq(tipAudience.email, email));
    const artist = await tipArtist(email);
    return done(
      artist
        ? `No more emails from ${artist.name}`
        : 'No more emails about payments',
      artist
    );
  } catch (error) {
    void captureError('[audience] unsubscribe error', error);
    return retry();
  }
}

// Old tip links only identify the address. Never guess which artist sent one,
// or let a failed optional preview prevent an unsubscribe.
async function tipArtist(email: string) {
  try {
    const rows = await db
      .select({ profileId: tipAudience.profileId })
      .from(tipAudience)
      .where(eq(tipAudience.email, email))
      .limit(2);
    if (rows.length === 1) return await publicArtist(rows[0].profileId);
  } catch (error) {
    void captureError('Tip email preview failed', error);
  }
  return undefined;
}

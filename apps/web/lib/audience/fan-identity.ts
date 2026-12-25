import { createHash } from 'node:crypto';
import { sql as drizzleSql } from 'drizzle-orm';

const contactExists = drizzleSql`SELECT 1 FROM audience_members`;

// Share the existing artist/fingerprint unique index across concurrent signups.
// Older rows may share a contact. Never choose between them or claim visits.
export function fanSignupQuery(
  artist: string,
  contact: { email: string; promo?: boolean } | { phone: string }
) {
  const email = 'email' in contact ? contact.email.trim().toLowerCase() : null;
  const phone = 'phone' in contact ? contact.phone : null;
  const promo = 'promo' in contact && contact.promo;
  const type = email ? 'email' : 'sms';
  const key = createHash('sha256')
    .update(JSON.stringify([artist, type, email ?? phone]))
    .digest('hex');
  const match = email
    ? drizzleSql`lower(trim(email)) = ${email}`
    : drizzleSql`phone = ${phone}`;
  return drizzleSql`
    INSERT INTO audience_members (creator_profile_id, fingerprint, type, display_name,
      email, phone, visits, attribution_source, intent_level, tags)
    SELECT ${artist}, ${`contact:${key}`}, ${type}, 'Subscriber', ${email}, ${phone}, 0,
      ${promo ? 'promo_download' : null}, ${promo ? 'high' : 'low'},
      ${promo ? '["promo"]' : '[]'}::jsonb
    WHERE NOT EXISTS (${contactExists}
      WHERE creator_profile_id = ${artist} AND ${match})
    ON CONFLICT (creator_profile_id, fingerprint) DO NOTHING
  `;
}

export function fanNameQuery(artist: string, email: string, name: string) {
  return drizzleSql`UPDATE audience_members SET display_name = ${name}, updated_at=now()
    WHERE creator_profile_id=${artist} AND lower(trim(email))=${email}
      AND NOT EXISTS (${contactExists} WHERE creator_profile_id=${artist}
        AND lower(trim(email))=${email} HAVING count(*) > 1)
      AND (display_name IS NULL OR trim(display_name) IN ('', 'Subscriber','Promo Subscriber'))`;
}

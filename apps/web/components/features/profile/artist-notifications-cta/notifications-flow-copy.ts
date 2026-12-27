/**
 * Consent wording (audience permission model). Jovie is the sender and sends
 * only verified events. Sharing with the artist is a separate, optional
 * choice made after subscribing, never implied here.
 */
export const CAPTURE_CONSENT_COPY: Record<'email' | 'sms', string> = {
  email:
    'By continuing, you agree to get emails from Jovie about this artist. Unsubscribe anytime.',
  sms: 'By continuing, you agree to get recurring automated texts from Jovie about this artist at this number. Consent is not a condition of purchase. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to cancel.',
};

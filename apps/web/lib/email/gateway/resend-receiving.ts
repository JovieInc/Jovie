/** Only the dedicated receiving endpoints can ever see a read credential. */
export function receivingUrl(emailId?: string): string {
  const base = 'https://api.resend.com/emails/receiving';
  return emailId === undefined
    ? `${base}?limit=100`
    : `${base}/${encodeURIComponent(emailId)}`;
}

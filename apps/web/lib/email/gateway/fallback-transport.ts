import type { EmailTransport, TransportResult } from './resend-transport';

/**
 * Primary provider with a backup. The backup sends only when the primary
 * proved it did not: after a timeout or an unclear answer a second send could
 * put two sign-in codes in one inbox, so the caller gets the error instead.
 */
export function withBackup(
  primary: EmailTransport,
  backup: EmailTransport
): EmailTransport {
  const via = (
    transport: EmailTransport,
    result: TransportResult
  ): TransportResult => ({ ...result, provider: transport.name });

  return {
    get name() {
      return primary.configured() ? primary.name : backup.name;
    },
    configured: () => primary.configured() || backup.configured(),
    async send(email) {
      if (!primary.configured()) return backup.send(email);
      const first = await primary.send(email);
      if (first.ok || first.delivery !== 'not-sent' || !backup.configured()) {
        return via(primary, first);
      }
      const second = via(backup, await backup.send(email));
      return second.ok
        ? { ...second, primaryError: first.error }
        : { ...second, error: `${first.error}; ${second.error}` };
    },
  };
}

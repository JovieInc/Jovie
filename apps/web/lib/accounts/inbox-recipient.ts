// Recognize outstanding leases even after a receiving domain change.
export function isInboxProofRecipient(email: string): boolean {
  return /^signup\+synthetic-canary-(?<lease>[a-f0-9]{20})@(?:inbound|notify)\.jov\.ie$/u.test(
    email
  );
}

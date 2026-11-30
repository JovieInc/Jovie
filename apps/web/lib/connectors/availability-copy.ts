/**
 * Artist-facing copy for a connector Jovie cannot start because its server
 * setup is missing. Shared by the server availability read and the card so
 * the two never drift. It states the fact; it promises no retry and names no
 * credential.
 */
export const CONNECTOR_NOT_OFFERED_REASON =
  "Jovie doesn't offer this connection.";

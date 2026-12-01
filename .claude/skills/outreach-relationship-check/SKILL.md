---
name: outreach-relationship-check
description: Check existing artist and representation relationships in Tim's two mailboxes during Lola's lead qualification, before cold outreach readiness.
---

# Outreach relationship check

Run this step for every Lola qualification batch before advancing its leads to
outreach ready. Check both mailboxes independently. Use an approved read-only
mail connector and verify the authenticated address before each search. The
required accounts are `t@timwhite.co` and `tim@jov.ie`. Keep a batch pending if
either mailbox search is unavailable or incomplete.

1. Collect each lead's public artist name, source and Instagram handles,
   public bio, known contact email, and labels from already-enriched Spotify
   releases. The management filter extracts named credits and the contact
   domain from these fields. Use any supplied manager, booking, label, and
   publisher credits in the search, alongside the artist name and handles.
2. Search for direct exchanges with the artist or their representation. Query
   both inbound and sent mail. Collect the authenticated mailbox, provider
   thread ID, and each candidate message's UTC date, From and To metadata.
   Discard newsletters, automated mail, and unrelated conversations. Pass only
   candidate metadata to the deterministic matcher. It requires both directions
   of a direct exchange with the same participant in a single thread.
3. Pass private JSON on stdin to the registry command in a clean batch branch.
   Keep input outside the repository and do not copy or log it.
4. When the registry changes, open one draft registry PR for the batch with
   `<!-- jovie-auto-ready: on-green -->`. Commit only the registry change.
   Check that generated entries contain public artist identities and only the
   thread link and date as mail evidence. Wait for the merged registry before
   advancing the batch. A confirmed match stays under Existing relationship
   for Tim. The outbound gate handles all send and draft exclusions.

```sh
NODE_OPTIONS=--conditions=react-server pnpm --filter @jovie/web exec tsx scripts/record-outreach-relationships.ts < /path/outside/repo/batch.json
```

The input object has `date` (batch date as YYYY-MM-DD), `checkedMailboxes`
(the two authenticated addresses after both searches are complete), and `leads` (objects with
`displayName` and optional `handle`, `instagramHandle`, `bio`, `contactEmail`,
and `labels`) plus `threads`. A thread has `mailbox`, `id`, and `messages`.
A message has `date`, `from` (an object with `address` and optional `name`),
and `to` (an array of the same participant objects).

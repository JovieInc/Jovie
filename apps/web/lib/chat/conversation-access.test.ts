import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it } from 'vitest';
import { ownedConversationCondition } from './conversation-access';

it.each([undefined, 'thread'])(
  'excludes claimed interview sessions before listing or opening a customer thread (%s)',
  conversationId => {
    const condition = ownedConversationCondition({
      audience: 'customer',
      creatorProfileId: 'profile',
      userId: 'user',
      conversationId,
    });
    const query = new PgDialect().sqlToQuery(condition!);
    expect(query.sql).toMatch(/"session_id" is null/i);
    expect(query.params).toEqual([
      ...(conversationId ? [conversationId] : []),
      'user',
      'profile',
      'OV | %',
    ]);
  }
);

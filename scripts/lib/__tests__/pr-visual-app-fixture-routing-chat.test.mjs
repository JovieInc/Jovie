import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('chat media visual routing', () => {
  it.each([
    'apps/web/app/api/chat/conversations/[id]/route.ts',
    'apps/web/lib/chat/conversation-queries.ts',
    'apps/web/lib/chat/turns.ts',
    'apps/web/lib/db/schema/chat.ts',
    'apps/web/lib/queries/useChatMutations.ts',
  ])('captures a populated chat for %s', file => {
    const plan = routeChangedFiles([file]);
    expect(plan.routes).toEqual(['/renders/surfaces/chat-tool-result']);
    expect(plan.missingCoverage).toBeUndefined();
  });
});

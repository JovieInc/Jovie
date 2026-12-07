import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('operator surface and brand routing', () => {
  it('does not read "ops" inside "Desktop" as an operator surface', () => {
    expect(
      routeChangedFiles([
        'apps/web/components/features/profile/ProfileDesktopSurface.tsx',
      ])
    ).toEqual({
      shouldReview: true,
      routes: ['/demo/showcase/public-profile'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it.each([
    'apps/web/app/admin/page.tsx',
    'apps/web/components/features/admin/AdminPanel.tsx',
    'apps/web/components/features/dashboard/AdminTable.tsx',
    'apps/web/components/features/dashboard/DevConsole.tsx',
    'apps/web/components/features/dashboard/ops-board.tsx',
    'apps/web/components/features/dashboard/ops/Board.tsx',
  ])('keeps a real operator path unsupported: %s', file => {
    const result = routeChangedFiles([file]);
    expect(result.routes).toEqual([]);
    expect(result.review_status).toBe('unavailable');
    expect(result.missingCoverage).toEqual([
      { file, reason: 'unsupported-surface' },
    ]);
  });

  it('routes the Fleet Room UI and its message projection to the guarded fixture', () => {
    const files = [
      'apps/web/app/app/(shell)/admin/room/page.tsx',
      'apps/web/app/app/(shell)/admin/room/RoomClient.tsx',
      'apps/web/components/features/agent-room/AgentRoom.tsx',
      'apps/web/components/features/agent-room/AgentRoom.stories.tsx',
      'apps/web/components/features/agent-room/AgentRoomComposer.states.stories.tsx',
      'apps/web/components/features/agent-room/AgentRoomComposer.tsx',
      'apps/web/lib/agent-room/linear-source.ts',
    ];
    expect(routeChangedFiles(files)).toEqual({
      shouldReview: true,
      routes: ['/renders/surfaces/fleet-room'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
  });

  it('classifies Fleet Room server data without exempting the operator page', () => {
    const serverFiles = [
      'apps/web/lib/ovie/fleet-room.server.ts',
      'apps/web/lib/ovie/linear-coordination-live.ts',
    ];
    expect(routeChangedFiles(serverFiles)).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });

    const operatorPage = 'apps/web/app/admin/page.tsx';
    expect(routeChangedFiles([...serverFiles, operatorPage])).toEqual(
      routeChangedFiles([operatorPage])
    );
  });

  it('classifies the Summer decision relay without exempting neighboring UI', () => {
    const relay =
      'apps/web/app/api/internal/ovie/summer-cards/[id]/decision/route.ts';
    const neighbor =
      'apps/web/app/api/internal/ovie/summer-cards/[id]/decision/panel.tsx';
    expect(routeChangedFiles([relay])).toEqual({
      shouldReview: false,
      routes: [],
      reason: 'no-ui-change',
      review_status: 'skipped',
    });
    expect(routeChangedFiles([relay, neighbor])).toEqual(
      routeChangedFiles([neighbor])
    );
  });

  it('captures the public /brand page', () => {
    expect(routeChangedFiles(['apps/web/app/brand/page.tsx'])).toEqual({
      shouldReview: true,
      routes: ['/brand'],
      reason: 'ui-change',
      review_status: 'advisory',
    });
    expect(routeChangedFiles(['apps/web/app/brand/layout.tsx']).routes).toEqual(
      ['/brand']
    );
  });
});

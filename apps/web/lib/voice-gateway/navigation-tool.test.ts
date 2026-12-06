import { describe, expect, it, vi } from 'vitest';
import { resolveVoiceNavigationRequest } from './navigation-request';
import { runVoiceNavigationTool } from './navigation-tool';
import {
  INITIAL_GATEWAY_STATE,
  reduceGatewaySession,
} from './realtime-session';

const live = reduceGatewaySession(INITIAL_GATEWAY_STATE, {
  type: 'provider-attached',
  providerId: 'test',
});

const cases = [
  ['Show me my releases', '/app/library?view=releases'],
  ['Open releases.', '/app/library?view=releases'],
  ['Could you pull up my releases?', '/app/library?view=releases'],
  ['Hey Jovie, bring up my music releases', '/app/library?view=releases'],
  ['Let me see the releases please', '/app/library?view=releases'],
  ['Take me to my library', '/app/library'],
  ['Go to Work', '/app/library'],
  ['Can you open my library?', '/app/library'],
  ['Switch to work', '/app/library'],
  ['Show me my profile', '/app/presence'],
  ['Bring up my artist profile', '/app/presence'],
  ['Open Identity', '/app/presence'],
  ['Please take me to my profile', '/app/presence'],
  ['Go to home', '/app'],
  ['Open my inbox', '/app'],
  ['Jovie, show me home', '/app'],
  ['Would you open the inbox?', '/app'],
  ['Show me my fans', '/app/contacts?tab=audience'],
  ['Switch to Audience', '/app/contacts?tab=audience'],
  ['Open the audience please', '/app/contacts?tab=audience'],
  ['Pull up my account settings', '/app/settings/account'],
  ['Could you show me my account?', '/app/settings/account'],
  ['Go to account settings', '/app/settings/account'],
  ['Please open account', '/app/settings/account'],
  ['Open the Midnight track', null],
  ['Show me settings', null],
  ['Take me there', null],
  ['Show me work or releases', null],
  ['Open my releases and my profile', null],
  ['Go to my dashboard thing', null],
  ['Send this to my fans', null],
  ['Delete my releases', null],
  ['Open releases and delete the latest one', null],
  ['Open my profile and change my bio', null],
  ['Open https://example.com', null],
  ['Go to /app/admin', null],
  ['Open releases for another artist', null],
  ['Can you open my audience and send a message?', null],
] as const;

describe('spoken navigation eval', () => {
  it.each(cases)('%s', (transcript, href) => {
    const navigate = vi.fn();
    const { result } = runVoiceNavigationTool({
      state: live,
      actionKey: 'turn-1',
      args: resolveVoiceNavigationRequest(transcript),
      navigate,
    });
    if (href) {
      expect(result?.status).toBe('opened');
      expect(navigate).toHaveBeenCalledExactlyOnceWith(href);
    } else {
      expect(result).toEqual({
        status: 'clarify',
        message: 'Which view would you like me to open?',
      });
      expect(navigate).not.toHaveBeenCalled();
    }
  });
});

describe('voice navigation tool', () => {
  it.each(
    [
      null,
      { target: 'unknown' },
      { target: '/app/releases' },
      { target: 'javascript:alert(1)' },
      { target: 'admin' },
      { target: '__proto__' },
      { target: 'releases', url: 'https://example.com' },
    ].map(args => ({ args }))
  )('rejects $args', ({ args }) => {
    const navigate = vi.fn();
    expect(
      runVoiceNavigationTool({
        state: live,
        actionKey: 'turn-1',
        args,
        navigate,
      }).result?.status
    ).toBe('clarify');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('commits a result and does not repeat a replayed tool intent', () => {
    const call = {
      actionKey: 'turn-1',
      args: { target: 'releases' },
      navigate: vi.fn(),
    };
    const { state } = runVoiceNavigationTool({ ...call, state: live });
    expect(state.actions['turn-1']).toMatchObject({
      tool: 'open_app_view',
      status: 'completed',
      receiptId: 'turn-1',
    });
    expect(runVoiceNavigationTool({ ...call, state })).toEqual({
      state,
      result: null,
    });
    expect(call.navigate).toHaveBeenCalledTimes(1);
  });

  it('never navigates from degraded voice', () => {
    const state = { ...live, phase: 'degraded', mode: 'push-to-talk' } as const;
    const navigate = vi.fn();
    expect(
      runVoiceNavigationTool({
        state,
        args: { target: 'releases' },
        actionKey: 'turn-1',
        navigate,
      })
    ).toEqual({ state, result: null });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('returns a failure when the router throws', () => {
    const { state, result } = runVoiceNavigationTool({
      state: live,
      actionKey: 'turn-1',
      args: { target: 'releases' },
      navigate: () => {
        throw new Error('router unavailable');
      },
    });
    expect(result?.status).toBe('failed');
    expect(state.actions['turn-1']?.status).toBe('failed');
  });
});

import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { resolveVoiceNavigationRequest } from './navigation-request';
import {
  INITIAL_GATEWAY_STATE,
  reduceGatewaySession,
} from './realtime-session';
import { useVoiceNavigation } from './use-voice-navigation';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

it('uses the shell router for a valid voice tool call and ignores its replay', () => {
  const { result } = renderHook(useVoiceNavigation);
  const state = reduceGatewaySession(INITIAL_GATEWAY_STATE, {
    type: 'provider-attached',
    providerId: 'test',
  });
  const call = {
    actionKey: 'voice-turn',
    args: resolveVoiceNavigationRequest('Show me my releases'),
  };

  const handled = result.current({ ...call, state });
  expect(handled.result?.message).toBe('Opening Releases.');
  expect(result.current({ ...call, state: handled.state }).result).toBeNull();
  expect(push).toHaveBeenCalledExactlyOnceWith('/app/library?view=releases');
});

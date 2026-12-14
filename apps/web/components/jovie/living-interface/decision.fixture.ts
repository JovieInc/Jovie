import { TOOL_UI_REGISTRY } from '@/lib/chat/tool-ui-registry';

export const decision = {
  kind: 'single-choice.v1',
  tool: TOOL_UI_REGISTRY.proposeNextStep,
  id: 'setup-preview',
  revision: 1,
  scope: 'demo:setup',
  prompt: 'What would you like to set up?',
  options: [
    { id: 'music', label: 'My Music Page' },
    { id: 'profile', label: 'My Profile' },
  ],
  actions: ['answer'],
  status: 'open',
} as const;

export type Answer = (typeof decision.options)[number]['id'];
export type Receipt = Answer | 'superseded' | 'denied' | null;

export function parseAnswer(text: string) {
  const value = text.toLowerCase().trim();
  return decision.options.find(
    option => option.id === value || option.label.toLowerCase() === value
  )?.id;
}

export function resolveAnswer(
  current: Receipt,
  request: { id: string; revision: number; scope: string; answer: string }
) {
  if (request.scope !== decision.scope || current === 'denied') return 'denied';
  if (
    request.id !== decision.id ||
    request.revision !== decision.revision ||
    current === 'superseded' ||
    !decision.options.some(option => option.id === request.answer)
  )
    return 'stale';
  if (current) return current === request.answer ? 'replay' : 'conflict';
  return 'accept';
}

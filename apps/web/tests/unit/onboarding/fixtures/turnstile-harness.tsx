import { useState } from 'react';
import { vi } from 'vitest';
import { OnboardingChat } from '@/components/features/onboarding/OnboardingChat';
import type { OnboardingTurnstileStatus } from '@/components/features/onboarding/OnboardingTurnstile';

export function TurnstileHarness({
  initialToken = null,
  onConversationActivity,
  resetTokenOnRejected = true,
  onTurnstileRejected = vi.fn(),
  onTurnstileRequired = vi.fn(),
  starterPrompt,
  unverifiedStatus = 'interactive',
}: Readonly<{
  initialToken?: string | null;
  onConversationActivity?: () => void;
  resetTokenOnRejected?: boolean;
  onTurnstileRejected?: () => void;
  onTurnstileRequired?: (message?: string) => void;
  starterPrompt?: string;
  unverifiedStatus?: OnboardingTurnstileStatus;
}>) {
  const [turnstileToken, setTurnstileToken] = useState(initialToken);
  const [instruction, setInstruction] = useState<string | null>(null);

  return (
    <OnboardingChat
      turnstileToken={turnstileToken}
      turnstileStatus={turnstileToken ? 'verified' : unverifiedStatus}
      turnstilePanel={
        instruction ? (
          <div data-testid='test-turnstile-panel'>{instruction}</div>
        ) : null
      }
      turnstilePanelVisible={Boolean(instruction)}
      onTurnstileRequired={message => {
        onTurnstileRequired(message);
        setInstruction(message ?? null);
      }}
      onTurnstileRejected={() => {
        onTurnstileRejected();
        if (resetTokenOnRejected) {
          setTurnstileToken(null);
        }
        setInstruction('One quick check before we send');
      }}
      onConversationActivity={onConversationActivity}
      starterHandoff={
        starterPrompt ? { kind: 'prompt', prompt: starterPrompt } : null
      }
    />
  );
}

export function ControlledStarterHarness({
  onTurnstileRequired = vi.fn(),
  starterPrompt,
  turnstileToken,
}: Readonly<{
  onTurnstileRequired?: (message?: string) => void;
  starterPrompt: string;
  turnstileToken: string | null;
}>) {
  return (
    <OnboardingChat
      turnstileToken={turnstileToken}
      turnstileStatus={turnstileToken ? 'verified' : 'interactive'}
      onTurnstileRequired={onTurnstileRequired}
      starterHandoff={{ kind: 'prompt', prompt: starterPrompt }}
    />
  );
}

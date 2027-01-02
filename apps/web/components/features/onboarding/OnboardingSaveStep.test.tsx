import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { firstVisit, OnboardingSaveStep } from './OnboardingSaveStep';
import { savePreview, terminalNextStep } from './onboardingChatHelpers';

vi.mock('./OnboardingLiveStep', () => ({
  OnboardingPagePreview: () => <div>Page preview</div>,
}));
vi.mock('@/features/auth', () => ({
  AuthShell: ({
    savePage: save,
  }: {
    savePage: import('../auth/save-page-auth').SavePageAuth;
  }) => (
    <button
      type='button'
      onClick={() => {
        if (save.page.step === 'save') save.openEmail();
        else if (save.page.step === 'email') save.sent('nora@example.com');
        else save.wrong(true);
      }}
    >
      Next
    </button>
  ),
}));
const beacon = vi.hoisted(() => vi.fn());
vi.mock('@/lib/tracking/json-beacon', () => ({ postJsonBeacon: beacon }));
beforeEach(() => sessionStorage.clear());

it('restores the pending step without another send and walks back to the confirmed address', async () => {
  const user = userEvent.setup();
  let back: (() => void) | null = null;
  const editAddress = vi.fn();
  const mount = () =>
    renderWithQueryClient(
      <OnboardingSaveStep
        flowId='setup'
        accessKind='waitlist'
        preview={savePreview('noravale', null, 'Nora Vale')}
        editAddress={editAddress}
        onBackChange={callback => {
          back = callback;
        }}
      />
    );
  const next = () => user.click(screen.getByRole('button', { name: 'Next' }));
  const previous = () => act(() => back?.());
  const heading = (name: string) =>
    expect(screen.getByRole('heading', { name })).toBeVisible();
  const save = mount();
  heading('Save your page');
  expect(screen.getByText('jov.ie/noravale')).toBeVisible();
  await next();
  await expectNoA11yViolations(save.container);
  save.unmount();
  const email = mount();
  heading('What’s your email?');
  expect(screen.queryByText('Page preview')).toBeNull();
  await next();
  await expectNoA11yViolations(email.container);
  email.unmount();
  const code = mount();
  heading('Check your email');
  expect(beacon).toHaveBeenCalledExactlyOnceWith(
    '/api/journey/step',
    expect.objectContaining({ step: 'save_shown' })
  );
  await expectNoA11yViolations(code.container);
  expect(screen.getByText(/nora@example.com/)).toBeVisible();
  await next();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'That code didn’t match. Use the newest email'
  );
  await expectNoA11yViolations(code.container);
  previous();
  heading('What’s your email?');
  previous();
  heading('Save your page');
  previous();
  expect(editAddress).toHaveBeenCalledTimes(1);
  code.unmount();
  sessionStorage.setItem(
    'save-page:setup:noravale',
    JSON.stringify({ step: 'session', sent: Date.now() })
  );
  mount();
  heading('Finish signing in');
  expect(screen.getByText('jov.ie/noravale')).toBeVisible();
  previous();
  heading('Save your page');
});

it('uses the same user turn across restored decisions, even if the assistant id changes', () => {
  const decision = (id: string) =>
    terminalNextStep([
      { id: 'first', role: 'user', parts: [] },
      {
        id,
        role: 'assistant',
        parts: [
          {
            type: 'tool-proposeNextStep',
            toolCallId: 'proposal',
            state: 'output-available',
            input: {},
            output: {
              action: 'propose_next_step',
              claimHandle: 'noravale',
              decision: { kind: 'waitlist', score: 1, rationale: 'request' },
            },
          },
        ],
      },
    ]);
  expect(decision('stream')?.flowId).toBe('first');
  expect(decision('restored')?.flowId).toBe('first');
  for (const step of ['auth_start', 'instant_access', 'waitlist']) {
    expect(firstVisit('first', step)).toBe(true);
    expect(firstVisit('first', step)).toBe(false);
  }
});

it('keeps saying a code is late after a reload, without claiming it was sent', () => {
  sessionStorage.setItem(
    'save-page:setup:noravale',
    JSON.stringify({
      step: 'code',
      email: 'nora@example.com',
      sent: Date.now(),
      unconfirmed: true,
    })
  );
  renderWithQueryClient(
    <OnboardingSaveStep
      flowId='setup'
      accessKind='waitlist'
      preview={savePreview('noravale', null, 'Nora Vale')}
      editAddress={vi.fn()}
    />
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    /taking longer than usual/i
  );
  expect(screen.queryByText(/We sent a code/)).toBeNull();
});

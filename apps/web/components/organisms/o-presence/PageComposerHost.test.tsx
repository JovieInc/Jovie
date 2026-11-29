import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OPresenceProvider, useOPresence } from './OPresenceProvider';
import {
  PageComposerHost,
  usePageComposerId,
  usePageComposerReplyPending,
} from './PageComposerHost';

function Probe() {
  const { pageComposerId, state } = useOPresence();
  return (
    <output data-testid='probe'>{`${state.id}:${pageComposerId ? 'led' : 'none'}`}</output>
  );
}

function Child() {
  return <span data-testid='id'>{usePageComposerId() ?? 'none'}</span>;
}

describe('PageComposerHost', () => {
  it('registers while mounted and releases on unmount', () => {
    const view = render(
      <OPresenceProvider>
        <Probe />
        <PageComposerHost>
          <textarea aria-label='Composer' />
        </PageComposerHost>
      </OPresenceProvider>
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('S3:led');
    view.rerender(
      <OPresenceProvider>
        <Probe />
      </OPresenceProvider>
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('S1:none');
  });

  it('adds no DOM box around its children', () => {
    const { container } = render(
      <OPresenceProvider>
        <PageComposerHost>
          <textarea aria-label='Composer' />
        </PageComposerHost>
      </OPresenceProvider>
    );
    expect(container.firstElementChild?.tagName).toBe('TEXTAREA');
  });

  it('gives its children an id, and nothing outside one', async () => {
    const view = render(
      <OPresenceProvider>
        <Child />
        <PageComposerHost>
          <Child />
        </PageComposerHost>
      </OPresenceProvider>
    );
    const [outside, inside] = screen.getAllByTestId('id');
    expect(outside).toHaveTextContent('none');
    expect(inside).not.toHaveTextContent('none');
    await act(async () => {});
    await expectNoA11yViolations(view.container);
  });

  it('hands its children the reply-pending flag, off by default', () => {
    const Pending = () => (
      <span data-testid='pending'>{String(usePageComposerReplyPending())}</span>
    );
    const view = render(
      <OPresenceProvider>
        <PageComposerHost>
          <Pending />
        </PageComposerHost>
      </OPresenceProvider>
    );
    expect(screen.getByTestId('pending')).toHaveTextContent('false');
    view.rerender(
      <OPresenceProvider>
        <PageComposerHost replyPending>
          <Pending />
        </PageComposerHost>
      </OPresenceProvider>
    );
    expect(screen.getByTestId('pending')).toHaveTextContent('true');
  });
});

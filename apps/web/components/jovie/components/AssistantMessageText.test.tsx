import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

// AssistantMessageText prewarms ChatMarkdown on idle; block that so teardown
// does not race a dynamic import after the jsdom environment is gone.
vi.hoisted(() => {
  vi.stubGlobal('requestIdleCallback', () => 0);
});

import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { fastRender } from '@/tests/utils/fast-render';
import { AssistantMessageText } from './AssistantMessageText';
import { EntityResolutionProvider } from './EntityResolutionProvider';

async function markdownReady() {
  await waitFor(() =>
    expect(
      document.querySelector('[data-source-markdown="ready"]')
    ).toBeTruthy()
  );
}

describe('AssistantMessageText', () => {
  it('shows the text immediately and hands it to the lazy ChatMarkdown chunk', async () => {
    fastRender(
      <AssistantMessageText content='Here is a plain assistant reply. (source: enrichment)' />
    );

    // Before the markdown chunk resolves the words are already on screen.
    expect(screen.getByText('Here is a plain assistant reply.')).toBeTruthy();
    await markdownReady();
    expect(screen.getByText('Here is a plain assistant reply.').tagName).toBe(
      'P'
    );
    expect(screen.queryByTestId('entity-mention-span')).toBeNull();
    expect(screen.queryByText(/source: enrichment/)).toBeNull();
  });

  it('renders entity wire tokens as subdued mention spans with hover cards', async () => {
    const user = userEvent.setup();
    fastRender(
      <AssistantMessageText content='Listen to @release:rel_1[Sober] tonight.' />
    );

    await markdownReady();
    const span = screen.getByTestId('entity-chip-popover-trigger');
    expect(span).toHaveTextContent('Unavailable reference');
    expect(span).toHaveClass('system-b-entity-chip-trigger');
    // One paragraph holds the whole sentence; the name never sits on its own.
    expect(span.closest('p')).toHaveTextContent(/^Listen to .+ tonight\.$/);
    expect(screen.queryByText('@release:rel_1[Sober]')).toBeNull();

    await user.click(screen.getByTestId('entity-chip-popover-trigger'));
    const content = await screen.findByTestId('entity-chip-popover-content');
    expect(content).toHaveAttribute('data-entity-kind', 'release');
    expect(content.textContent).toContain('Unavailable reference');
  });

  it('renders an own-profile mention with the creator name and a You card', async () => {
    const user = userEvent.setup();
    fastRender(
      <EntityResolutionProvider profileId='p1' ownProfileLabel='Tim White'>
        <AssistantMessageText content='Your page @profile:p1[Stale Name] is live.' />
      </EntityResolutionProvider>
    );

    await markdownReady();
    const trigger = screen.getByTestId('entity-chip-popover-trigger');
    expect(trigger).toHaveTextContent('Profile: Tim White');
    expect(screen.queryByText(/Stale Name/)).toBeNull();
    expect(screen.queryByText(/@profile:/)).toBeNull();

    await user.click(trigger);
    const content = await screen.findByTestId('entity-chip-popover-content');
    expect(content).toHaveAttribute('data-entity-kind', 'profile');
    expect(content.textContent).toContain('Artist · You');
  });

  it('renders a Markdoc entity through the same scoped profile chip', async () => {
    fastRender(
      <EntityResolutionProvider profileId='p1' ownProfileLabel='Tim White'>
        <AssistantMessageText
          content={'Your page {% entity kind="profile" id="p1" /%} is live.'}
        />
      </EntityResolutionProvider>
    );

    expect(
      await screen.findByTestId('entity-chip-popover-trigger')
    ).toHaveTextContent('Profile: Tim White');
    expect(screen.queryByText(/{%/)).toBeNull();
  });

  it("shows another creator's profile id as unavailable", () => {
    fastRender(
      <EntityResolutionProvider profileId='p1' ownProfileLabel='Tim White'>
        <AssistantMessageText content='See @profile:p2[Someone Else] too.' />
      </EntityResolutionProvider>
    );

    expect(screen.getByTestId('entity-chip-popover-trigger')).toHaveTextContent(
      'Unavailable reference'
    );
    expect(screen.queryByText(/Someone Else/)).toBeNull();
  });

  it('keeps a list item and a bold phrase whole around a mention', async () => {
    fastRender(
      <AssistantMessageText
        content={
          'Two moves:\n\n1. Pitch @release:rel_1[Sober] today\n2. **Pin @release:rel_1[Sober]**, then try /skill:generateAlbumArt'
        }
      />
    );
    await markdownReady();
    const [pitch, pin, ...rest] = screen.getAllByRole('listitem');
    expect(rest).toEqual([]);
    expect(pitch).toHaveTextContent(/^Pitch .+ today$/);
    expect(pin).toHaveTextContent(/^Pin .+, then try Generate album art$/);
    expect(pin?.querySelector('strong')).toHaveTextContent(/^Pin .+$/);
  });

  it('renders skill tokens as neutral assistant mentions', () => {
    fastRender(
      <AssistantMessageText content='Try /skill:generateAlbumArt next.' />
    );

    expect(screen.getByTestId('assistant-skill-mention')).toHaveTextContent(
      'Generate album art'
    );
    expect(screen.queryByText('/skill:generateAlbumArt')).toBeNull();
  });
});

describe('AssistantMessageText certificate states', () => {
  const longReply = [
    '## Launch plan for The Extended Midnight Drive Sessions (Deluxe Anniversary Edition)',
    '',
    '1. Upload the final masters and confirm the ISRC codes match the distributor sheet.',
    '2. Point https://open.spotify.com/artist/0abcdefghijklmnopqrstuvwxyz1234567890 at the new smart link.',
    '',
    'Try /skill:generateAlbumArt for alternate artwork.',
  ].join('\n');

  it('has no axe violations for an empty first frame', async () => {
    const { container } = fastRender(
      <AssistantMessageText content='' isStreaming />
    );
    await expectNoA11yViolations(container);
  });

  it.each([
    [
      'streaming partial reply',
      'I found @release:rel_pending[Midnight Drive] and the next st',
      true,
    ],
    ['long structured reply', longReply, false],
    [
      'unresolved reference',
      'Review @release:missing[Private title] first.',
      false,
    ],
  ] as const)(
    'has no axe violations: %s',
    async (_state, content, isStreaming) => {
      const { container } = fastRender(
        <AssistantMessageText content={content} isStreaming={isStreaming} />
      );
      await markdownReady();
      await expectNoA11yViolations(container);
    }
  );

  it('draws nothing for an empty first frame', () => {
    const { container } = fastRender(
      <AssistantMessageText content='' isStreaming />
    );
    expect(container).toHaveTextContent('');
    expect(document.querySelector('[data-source-markdown]')).toBeNull();
    expect(screen.queryByTestId('entity-chip-popover-trigger')).toBeNull();
  });

  it('keeps a half-streamed sentence and an unresolved reference without leaking wire syntax', async () => {
    fastRender(
      <AssistantMessageText
        content='I found @release:rel_pending[Midnight Drive] and the next st'
        isStreaming
      />
    );
    await markdownReady();
    expect(screen.getByText(/and the next st/)).toBeInTheDocument();
    expect(screen.getByTestId('entity-chip-popover-trigger')).toHaveTextContent(
      'Unavailable reference'
    );
    expect(screen.queryByText(/@release:/)).toBeNull();
  });

  it('keeps a long reply whole, including its skill mention', async () => {
    fastRender(<AssistantMessageText content={longReply} />);
    await markdownReady();
    expect(screen.getByRole('heading')).toHaveTextContent(
      'Launch plan for The Extended Midnight Drive Sessions'
    );
    expect(screen.getByTestId('assistant-skill-mention')).toHaveTextContent(
      'Generate album art'
    );
  });

  it('renders a right-to-left reply with its entity mention and stays axe-clean', async () => {
    const { container } = fastRender(
      <div dir='rtl' lang='ar'>
        <AssistantMessageText content='استمع إلى @release:rel_1[ليلة في القاهرة] الليلة.' />
      </div>
    );
    await markdownReady();
    expect(container).toHaveTextContent('استمع إلى');
    expect(
      screen.getByTestId('entity-chip-popover-trigger')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});

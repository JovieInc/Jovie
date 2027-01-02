import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  type PersistedToolEvent,
  toolEventToMessagePart,
} from '@/lib/chat/tool-events';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import {
  buildFailedToolEvent,
  buildRunningToolEvent,
  buildSucceededToolEvent,
} from '@/lib/onboarding/presence-build/tool-events';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { TOOL_STATUS_PARTS } from './fixtures/tool-status';
import { MERCH_SOURCE_SELECTION_TITLE } from './merch-tool-artifacts';
import { hydratePersistedMessageParts } from './message-parts';
import { ToolPartsRenderer } from './tool-ui';

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { readonly children?: ReactNode }) => (
    <button type='button'>{children}</button>
  ),
}));

vi.mock('@/lib/chat/locked-tools', () => {
  throw new Error(
    'tool-ui must not import server analytics through locked-tools'
  );
});

describe('ToolPartsRenderer onboarding steps', () => {
  it.each([
    buildRunningToolEvent('surface_library_opportunities'),
    buildFailedToolEvent('surface_library_opportunities'),
    buildSucceededToolEvent('surface_library_opportunities', {
      title: 'Worth a look',
      summary: '',
      facts: [{ label: 'Repair queue', value: '0 open' }],
    }),
  ])('never draws a $state setup step in the chat', event => {
    const { container } = render(
      <ToolPartsRenderer
        variant='chat'
        parts={[toolEventToMessagePart(event)]}
      />
    );
    expect(container).toHaveTextContent('');
  });

  it('keeps the working line on "Thinking" while a setup step runs', () => {
    render(
      <ToolPartsRenderer
        isStreaming
        isThinking
        variant='chat'
        parts={[
          toolEventToMessagePart(
            buildRunningToolEvent('surface_library_opportunities')
          ),
        ]}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Thinking');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('ToolPartsRenderer profile drafts', () => {
  const part = (toolCallId: string) => ({
    type: 'dynamic-tool',
    toolName: 'proposeProfileEdit',
    toolCallId,
    state: 'output-available',
    input: {},
    output: {
      success: true,
      preview: {
        field: 'displayName',
        fieldLabel: 'Display name',
        currentValue: 'Old Name',
        newValue: 'New Name',
      },
    },
  });
  const draft = (toolCallId: string) =>
    renderWithQueryClient(
      <ToolPartsRenderer
        variant='chat'
        profileId='profile-1'
        parts={[part(toolCallId) as never]}
      />
    );

  it('remembers a decision for that draft only', () => {
    localStorage.clear();
    const first = draft('call-1');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    first.unmount();

    const reopened = draft('call-1');
    expect(screen.getByText('Draft Discarded')).toBeInTheDocument();
    reopened.unmount();

    draft('call-2');
    expect(screen.getByRole('button', { name: 'Save Name' })).toBeEnabled();
  });
});

describe('ToolPartsRenderer ops data cards', () => {
  it('renders a summer.ops-card.v1 payload as an ops data card', () => {
    render(
      <ToolPartsRenderer
        variant='chat'
        parts={[
          {
            type: 'dynamic-tool',
            toolName: 'summer_ops_snapshot',
            toolCallId: 'tool-ops-card',
            state: 'output-available',
            input: {},
            output: {
              success: true,
              summary: 'Shipping read complete.',
              card: {
                schema: 'summer.ops-card.v1',
                kind: 'shipping',
                title: 'Shipping lanes',
                state: 'fresh',
                observedAt: '2026-09-27T09:00:00.000Z',
                source: 'ubuntu-operational-truth',
                facts: [{ label: 'Merge queue', value: '3' }],
                series: {
                  label: 'Live counts',
                  points: [{ label: 'Queued', value: 3 }],
                },
              },
            },
          },
        ]}
      />
    );

    const card = screen.getByTestId('chat-ops-data-card');
    expect(card).toHaveAttribute('data-card-kind', 'shipping');
    expect(screen.getByText('Shipping lanes')).toBeInTheDocument();
    expect(
      screen.queryByText('Shipping read complete.')
    ).not.toBeInTheDocument();
    expect(screen.getByText('Merge queue')).toBeInTheDocument();
    expect(screen.getByTestId('chat-ops-data-card-chart')).toHaveTextContent(
      'Queued'
    );
  });

  it('falls back to a status row when the ops card payload is malformed', () => {
    // Unconfirmed rows are hidden by default; the fallback row is a verbose view.
    window.localStorage.setItem('jovie:chat-verbose', '1');
    render(
      <ToolPartsRenderer
        variant='chat'
        parts={[
          {
            type: 'dynamic-tool',
            toolName: 'summer_ops_snapshot',
            toolCallId: 'tool-ops-card-bad',
            state: 'output-available',
            input: {},
            output: {
              success: true,
              summary: 'Shipping read complete.',
              card: { schema: 'summer.ops-card.v1', kind: 'shipping' },
            },
          },
        ]}
      />
    );

    expect(screen.queryByTestId('chat-ops-data-card')).not.toBeInTheDocument();
    expect(screen.getByTestId('tool-status-row')).toBeInTheDocument();
    window.localStorage.removeItem('jovie:chat-verbose');
  });
});

describe('ToolPartsRenderer locked tool output', () => {
  it('renders the upgrade state through the client-safe lock contract', () => {
    render(
      <ToolPartsRenderer
        variant='chat'
        parts={[
          {
            type: 'dynamic-tool',
            toolName: 'generateAlbumArt',
            toolCallId: 'tool-locked-album-art',
            state: 'output-available',
            input: {},
            output: {
              success: true,
              locked: true,
              reason: 'Album art requires the Max plan.',
              plan_required: 'Max',
              upgrade_cta: 'Upgrade to Max to unlock album art.',
            },
          },
        ]}
      />
    );

    expect(screen.getByTestId('tool-status-row')).toHaveAttribute(
      'data-tool-locked',
      'true'
    );
    expect(screen.getByText('Album art is a Max feature')).toBeInTheDocument();
    expect(
      screen.getByText('Album art requires the Max plan.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Upgrade to Max' })
    ).toBeInTheDocument();
  });

  it('falls back to the canonical paid plan when plan_required is absent', () => {
    render(
      <ToolPartsRenderer
        variant='chat'
        parts={[
          {
            type: 'dynamic-tool',
            toolName: 'generateAlbumArt',
            toolCallId: 'tool-locked-default-plan',
            state: 'output-available',
            input: {},
            output: {
              success: true,
              locked: true,
              reason: 'Album art requires a paid plan.',
            },
          },
        ]}
      />
    );

    expect(
      screen.getByRole('button', { name: `Upgrade to ${PRO_NAME}` })
    ).toBeInTheDocument();
  });
});

it('keeps an approval request pending with one accessible status owner', () => {
  const { container } = render(
    <ToolPartsRenderer variant='chat' parts={TOOL_STATUS_PARTS.pending} />
  );
  expect(screen.getByRole('status')).toHaveAttribute(
    'data-operation-status',
    'pending'
  );
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(container.querySelector('[data-fill="check"]')).toBeNull();
});

describe('ToolPartsRenderer merch status title', () => {
  it('titles a succeeded findMerchSources status row from the merch outcome', () => {
    const event: PersistedToolEvent = {
      schemaVersion: 2,
      toolCallId: 'source-call-tool-ui',
      toolName: 'findMerchSources',
      state: 'succeeded',
      uiHint: 'status',
      retryable: false,
      output: {
        success: true,
        state: 'source_selection_required',
        message: 'Pick a catalog phrase before any artwork is generated.',
        candidates: [],
      },
    };

    render(
      <ToolPartsRenderer
        variant='chat'
        parts={hydratePersistedMessageParts('', [event])}
      />
    );

    expect(screen.getByTestId('tool-status-row')).toHaveAttribute(
      'data-tool-state',
      'succeeded'
    );
    expect(screen.getByText(MERCH_SOURCE_SELECTION_TITLE)).toBeInTheDocument();
    expect(screen.queryByText('Merch source ready')).not.toBeInTheDocument();
  });
});

it('groups pitch results for one song and reopens each saved service draft', async () => {
  const parts = ['spotify', 'apple_music'].map(platform =>
    toolEventToMessagePart({
      schemaVersion: 2,
      toolCallId: platform,
      toolName: 'generateReleasePitch',
      state: 'succeeded',
      uiHint: 'artifact',
      output: {
        success: true,
        releaseTitle: 'Window',
        pitch: {
          platform,
          target: 'playlist',
          destinationLabel: platform,
          audience: 'curator',
          subjectLine: null,
          body: 'First draft',
          generatedAt: '2026-01-01',
          modelUsed: 'fixture',
        },
        edits: { draft: { body: platform, subjectLine: 'Window', count: 1 } },
      },
    })
  );
  const { container } = render(
    <ToolPartsRenderer variant='chat' parts={parts} />
  );
  const body = () => screen.getByRole('textbox', { name: 'Pitch' });
  // The editor arrives in its own chunk; one loading block holds its place.
  expect(container.querySelectorAll('.skeleton')).toHaveLength(1);
  expect(await screen.findByRole('textbox', { name: 'Pitch' })).toHaveValue(
    'spotify'
  );
  expect(container.querySelector('.skeleton')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Apple Music' }));
  expect(body()).toHaveValue('apple_music');
  expect(screen.getAllByRole('button', { name: 'Copy Pitch' })).toHaveLength(1);
});

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import {
  ArtistSelectionForm,
  ArtistSelectionFormView,
} from './ArtistSelectionForm';
import type { SearchResult, UseArtistSelectionFormReturn } from './types';

const artist: SearchResult = {
  id: 'artist-1',
  name: 'Sasha Waves',
  url: 'https://open.spotify.com/artist/artist-1',
  popularity: 62,
};

const noop = () => undefined;

const baseArgs: UseArtistSelectionFormReturn = {
  selectedArtist: null,
  pendingClaim: null,
  state: { loading: false, error: null, retryCount: 0 },
  searchError: null,
  isLoading: false,
  options: [],
  handleArtistSelect: noop,
  handleInputChange: noop,
  handleSubmit: async () => undefined,
  handleSkip: noop,
  retryOperation: noop,
};

const meta = {
  title: 'Features/Dashboard/Organisms/ArtistSelectionForm/ArtistSelectionForm',
  component: ArtistSelectionFormView,
  parameters: {
    layout: 'fullscreen',
  },
  args: baseArgs,
} satisfies Meta<typeof ArtistSelectionFormView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Loading: the artist search is running, and a saved choice is being stored. */
export const LoadingSearch: Story = {
  args: { isLoading: true, state: { ...baseArgs.state, loading: true } },
};

/** Empty: the search found no artists for the typed name. */
export const EmptyNoResults: Story = {
  args: { options: [], searchError: 'No artists found' },
};

/** Error: saving failed, with a retry that is still allowed. */
export const ErrorSaveFailed: Story = {
  args: {
    selectedArtist: artist,
    state: {
      loading: false,
      error: 'Could not save your artist',
      retryCount: 1,
    },
  },
};

/** Partial: a pending claim from Spotify asks the artist to confirm. */
export const PartialPendingClaim: Story = {
  args: {
    pendingClaim: {
      spotifyId: 'artist-1',
      artistName: 'Sasha Waves',
      timestamp: 0,
    },
    options: [{ id: 'artist-1', name: 'Sasha Waves' }],
  },
};

/** Long content: a long artist name truncates in the selected card. */
export const LongContentArtistName: Story = {
  args: {
    selectedArtist: {
      ...artist,
      name: 'Sasha Waves and the Extremely Long Named Touring Collective Orchestra',
    },
  },
};

/** Offline: the search cannot reach Spotify and says so, with retries used up. */
export const OfflineRetriesUsedUp: Story = {
  args: {
    state: {
      loading: false,
      error: 'You appear to be offline',
      retryCount: 3,
    },
  },
};

/** RTL: the form mirrors in a right-to-left document. */
export const RtlForm: Story = {
  args: { selectedArtist: artist },
  decorators: [
    function RtlDecorator(Story: () => ReactNode) {
      return (
        <div dir='rtl'>
          <Story />
        </div>
      );
    },
  ],
};

function pendingClaimSearch(deferClaim: boolean) {
  const previousClaim = sessionStorage.getItem('pendingClaim');
  sessionStorage.setItem(
    'pendingClaim',
    JSON.stringify({
      spotifyId: artist.id,
      artistName: artist.name,
      timestamp: 0,
    })
  );

  const realFetch = globalThis.fetch;
  const claimResponse = Promise.withResolvers<void>();
  globalThis.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : input,
      location.href
    );
    if (url.pathname !== '/api/spotify/search') return realFetch(input, init);

    if (deferClaim && url.searchParams.get('q') === artist.name) {
      await claimResponse.promise;
    } else {
      claimResponse.resolve();
    }
    return Response.json([artist]);
  };

  return () => {
    claimResponse.resolve();
    globalThis.fetch = realFetch;
    if (previousClaim === null) {
      sessionStorage.removeItem('pendingClaim');
    } else {
      sessionStorage.setItem('pendingClaim', previousClaim);
    }
  };
}

function PendingClaimForm() {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <ArtistSelectionForm />
    </QueryClientProvider>
  );
}

export const EditingWinsOverPendingClaim: Story = {
  beforeEach: () => pendingClaimSearch(true),
  render: () => <PendingClaimForm />,
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement);
    const picker = canvas.getByRole('combobox', { name: 'Artist Profile' });
    const continueButton = canvas.getByRole('button', {
      name: 'Continue with This Artist',
    });

    await step(
      'Edit the search while a pending claim can still resolve',
      async () => {
        await userEvent.type(picker, 'Waves');
        await canvas.findByRole('option', { name: artist.name });
        await expect(continueButton).toBeDisabled();
        await expect(picker).toHaveFocus();
      }
    );

    await step('Select the current result explicitly', async () => {
      await userEvent.keyboard('{ArrowDown}{Enter}');
      await expect(continueButton).toBeEnabled();
    });
  },
};

export const RemovingPendingClaimStaysCleared: Story = {
  beforeEach: () => pendingClaimSearch(false),
  render: () => <PendingClaimForm />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const remove = await canvas.findByRole('button', {
      name: `Remove ${artist.name}`,
    });
    await userEvent.click(remove);
    await expect(
      canvas.getByRole('button', { name: 'Continue with This Artist' })
    ).toBeDisabled();
  },
};

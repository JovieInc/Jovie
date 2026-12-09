import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  WorkRef,
  WorkVersionStackView,
  WorkVersionView,
} from '@/lib/library/version-stacks';
import { workVersionsQueryKey } from '@/lib/queries/useWorkVersionsQuery';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryFileVersions } from './LibraryFileVersions';

const WORK_ID = '7f3c2a10-4b6e-4d2a-9c1e-5a8b0d3f6e21';
const WORK_REF: WorkRef = { workType: 'release', workId: WORK_ID };

function version(overrides: Partial<WorkVersionView>): WorkVersionView {
  return {
    id: 'v',
    versionNumber: 1,
    role: 'mix',
    kind: 'audio',
    stemLabel: null,
    parentVersionId: null,
    origin: 'recorded',
    fileName: 'mix.wav',
    mimeType: 'audio/wav',
    sizeBytes: 1,
    durationMs: 212_000,
    storageUrl: 'https://cdn.invalid/mix.wav',
    checksumSha256: null,
    authorUserId: null,
    createdAt: null,
    implicit: false,
    isMaster: false,
    isDefault: false,
    ...overrides,
  };
}

function view(
  groups: WorkVersionStackView['groups'],
  source: WorkVersionStackView['source'] = 'stack'
): WorkVersionStackView {
  return {
    work: WORK_REF,
    stackId: 'stack-1',
    source,
    versions: groups.flatMap(group => [group.version, ...group.children]),
    groups,
    master: null,
  };
}

const MASTER_STACK = view([
  {
    version: version({
      id: 'v3',
      versionNumber: 3,
      role: 'master',
      fileName: 'Take Me Over (Master).wav',
      isMaster: true,
      isDefault: true,
    }),
    children: [
      version({
        id: 'v4',
        versionNumber: 4,
        role: 'stem',
        stemLabel: 'Drums',
        parentVersionId: 'v3',
        fileName: 'drums.wav',
      }),
      version({
        id: 'v5',
        versionNumber: 5,
        role: 'stem',
        stemLabel: 'Vocals',
        parentVersionId: 'v3',
        fileName: 'vocals.wav',
      }),
    ],
  },
  { version: version({ id: 'v2', versionNumber: 2 }), children: [] },
  { version: version({ id: 'v1', versionNumber: 1 }), children: [] },
]);

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient();
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

async function settled(client: QueryClient) {
  await waitFor(() => {
    const status = client.getQueryState(workVersionsQueryKey(WORK_REF))?.status;
    expect(status === 'success' || status === 'error').toBe(true);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LibraryFileVersions', () => {
  it.each([
    ['a legacy-only work', jsonResponse(view([], 'legacy'))],
    ['an empty stack', jsonResponse(view([], 'empty'))],
  ])('shows only the Add Version row for %s', async (_label, response) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    const { client } = renderWithClient(
      <LibraryFileVersions workRef={WORK_REF} />
    );
    await settled(client);
    const section = await screen.findByTestId('library-file-versions');
    expect(section.querySelector('ul')).toBeNull();
    expect(screen.getByTestId('library-add-version-row')).toHaveTextContent(
      'Add Version'
    );
  });

  it.each([
    ['a failed read', jsonResponse({ error: 'Release not found' }, 404)],
    ['an unexpected payload', jsonResponse({ nope: true })],
  ])('renders nothing for %s', async (_label, response) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);
    const { client, container } = renderWithClient(
      <LibraryFileVersions workRef={WORK_REF} />
    );
    await settled(client);
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/library/versions?workType=release&workId=${WORK_ID}`,
      expect.anything()
    );
    expect(screen.queryByTestId('library-file-versions')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it('makes no request and renders nothing without a work or a client', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { container } = renderWithClient(
      <LibraryFileVersions workRef={null} />
    );
    expect(container).toBeEmptyDOMElement();
    const bare = render(<LibraryFileVersions workRef={WORK_REF} />);
    expect(bare.container).toBeEmptyDOMElement();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps the version history and Add Version row axe-clean', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(MASTER_STACK));
    const { client, container } = renderWithClient(
      <LibraryFileVersions workRef={WORK_REF} />
    );
    await settled(client);
    expect(await screen.findByTestId('library-file-versions')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('renders versions newest first with stems under their mix', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(MASTER_STACK));
    renderWithClient(<LibraryFileVersions workRef={WORK_REF} />);
    const section = await screen.findByTestId('library-file-versions');
    expect(section).toHaveTextContent('Versions');
    const rows = Array.from(
      section.querySelectorAll('[data-testid^="library-file-version-v"]')
    ).map(row => row.getAttribute('data-testid'));
    expect(rows).toEqual([
      'library-file-version-v3',
      'library-file-version-v2',
      'library-file-version-v1',
    ]);
    const master = screen.getByTestId('library-file-version-v3');
    expect(master).toHaveTextContent('v3 · Master');
    expect(master).toHaveTextContent('Take Me Over (Master).wav');
    expect(master).toHaveTextContent('3:32');
    expect(
      screen
        .getAllByTestId('library-file-version-marker')
        .map(m => m.textContent)
    ).toEqual(['Master']);
    const stems = screen.getByRole('list', { name: 'Stems for v3 · Master' });
    expect(stems).toHaveTextContent('Drums');
    expect(stems).toHaveTextContent('vocals.wav');
    expect(screen.getByTestId('library-file-version-v2')).toHaveTextContent(
      'v2 · Mix'
    );
    expect(screen.queryByTestId('library-file-versions-toggle')).toBeNull();
    expect(screen.getByTestId('library-add-version-row')).toBeInTheDocument();
  });

  it('collapses to the newest three versions behind Show All', async () => {
    const many = view(
      [5, 4, 3, 2, 1].map(n => ({
        version: version({ id: `v${n}`, versionNumber: n }),
        children: [],
      }))
    );
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(many));
    renderWithClient(<LibraryFileVersions workRef={WORK_REF} />);
    const toggle = await screen.findByRole('button', {
      name: 'Show All 5 Versions',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('library-file-version-v3')).toBeInTheDocument();
    expect(screen.queryByTestId('library-file-version-v2')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByTestId('library-file-version-v1')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Show Fewer Versions' })
    ).toHaveAttribute('aria-expanded', 'true');
  });
});

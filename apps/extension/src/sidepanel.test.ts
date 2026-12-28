import type {
  ExtensionEntitySummary,
  ExtensionSummaryResponse,
} from '@jovie/extension-contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tabUrl = 'https://workstation.awal.com/new-release';
const nextUrl = 'https://workstation.awal.com/edit-release';
const sameTab = { id: 10, windowId: 1, active: true, url: tabUrl };
const nextTab = { ...sameTab, id: 20, url: nextUrl };
const artistId = '6M2wZ9GZgrQXHCFfjv46we';
const artistUrl = `https://open.spotify.com/artist/${artistId}`;
const artistName = 'Night Shift & Friends';
const spotifyTab = {
  ...sameTab,
  url: `https://open.spotify.com/intl-en/artist/${artistId}?si=tracking#tab`,
  title: `${artistName} | Spotify`,
};
const entity: ExtensionEntitySummary = {
  id: 'release',
  kind: 'release',
  title: 'Release',
  imageUrl: null,
  subtitle: null,
  metadataLine: null,
  primaryAction: { kind: 'insert', label: 'Insert' },
  fields: [
    {
      id: 'release-title',
      label: 'Release Title',
      value: 'Title',
      actions: ['copy', 'insert'],
    },
  ],
};

function summary(
  title: string,
  status: ExtensionSummaryResponse['status'] = 'ready'
) {
  return {
    subject: 'account-a',
    status,
    context: {
      pageKind: 'release',
      host: 'workstation.awal.com',
      url: tabUrl,
      title,
      statusLabel: title,
    },
    shellCopy: { title, body: 'Context' },
    suggestion: status === 'ready' ? entity : null,
    entities: status === 'ready' ? [entity] : [],
    discoverySuggestions: [],
  } satisfies ExtensionSummaryResponse;
}

function artistSummary(hasProfile: boolean) {
  return {
    ...summary(artistName),
    context: {
      pageKind: 'discovery',
      host: 'open.spotify.com',
      url: artistUrl,
      title: artistName,
      statusLabel: 'Review artist',
    },
    suggestion: null,
    entities: [],
    discoverySuggestions: [{ artistId, artistUrl, artistName, hasProfile }],
  } satisfies ExtensionSummaryResponse;
}

function event<Args extends unknown[]>() {
  let callback: ((...args: Args) => void) | undefined;
  return {
    addListener(listener: (...args: Args) => void) {
      callback = listener;
    },
    dispatch(...args: Args) {
      callback?.(...args);
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

function harness() {
  let tab = sameTab;
  let subject: string | null = 'account-a';
  let token = 'document-a';
  let insertSucceeds = true;
  const onActivated = event<[{ windowId: number; tabId: number }]>();
  const onUpdated =
    event<[number, { status?: string; url?: string }, typeof tab]>();
  const sendMessage = vi.fn(
    async (
      _id: number,
      message: { type: string },
      _options: { frameId: number }
    ) => {
      switch (message.type) {
        case 'jovie:get-document':
          return { ok: true, pageUrl: tab.url, documentToken: token };
        case 'jovie:autofill':
          return {
            ok: true,
            appliedCount: 1,
            skippedCount: 2,
            undoToken: 'undo-a',
          };
        case 'jovie:undo':
          return { ok: true, appliedCount: 1, skippedCount: 0 };
        case 'jovie:get-insert-preview':
          return {
            ok: true,
            targetLabel: 'Song Title',
            adapterId: 'awal-project',
          };
        case 'jovie:insert-text':
          return insertSucceeds
            ? { ok: true, targetLabel: 'Song Title', adapterId: 'awal-project' }
            : { ok: false, error: 'The focused field changed.' };
        default:
          throw new Error('Unexpected message');
      }
    }
  );
  let apiOrigin = 'https://jov.ie';
  const fetchSummary = vi.fn(async (pageUrl: string) =>
    Response.json(summary(pageUrl === tabUrl ? 'First page' : 'Second page'))
  );
  const actionLog = vi.fn(
    async (_init: RequestInit | undefined) => new Response()
  );
  const fetchFlags = vi.fn(async () =>
    Response.json({
      signedIn: subject !== null,
      subject,
      domains: [{ host: 'workstation.awal.com', mode: 'write', label: 'AWAL' }],
      chatPromptEnabled: false,
    })
  );
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/flags')) return fetchFlags();
    if (url.pathname.endsWith('/summary'))
      return fetchSummary(url.searchParams.get('url') ?? '');
    if (url.pathname.endsWith('/action-log')) return actionLog(init);
    if (url.pathname.endsWith('/session/status'))
      return Response.json({ signedIn: true, profile: null });
    throw new Error('Unexpected endpoint');
  });
  const clipboard = { writeText: vi.fn(async () => {}) };
  const createTab = vi.fn(async (_options: { url: string }) => ({}));
  vi.stubGlobal('chrome', {
    tabs: {
      query: async () => [tab],
      create: createTab,
      sendMessage,
      onActivated,
      onUpdated,
    },
    storage: {
      local: {
        get: async () => ({ apiBaseUrl: apiOrigin }),
        set: async () => {},
        remove: async () => {},
      },
      onChanged: event(),
    },
    permissions: { contains: async () => true },
  });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('navigator', { clipboard });
  return {
    actionLog,
    clipboard,
    createTab,
    fetch,
    fetchFlags,
    fetchSummary,
    onActivated,
    onUpdated,
    sendMessage,
    setTab(next: typeof tab) {
      tab = next;
    },
    setSubject(next: string | null) {
      subject = next;
    },
    setOrigin(next: string) {
      apiOrigin = next;
    },
    setDocumentToken(next: string) {
      token = next;
    },
    setInsertSucceeds(next: boolean) {
      insertSucceeds = next;
    },
  };
}

function button(label: string) {
  return [...document.querySelectorAll('button')].find(
    el => el.textContent === label
  );
}

async function click(label: string) {
  await vi.waitFor(() => expect(button(label)?.disabled).toBe(false));
  button(label)?.click();
}

beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(() => vi.unstubAllGlobals());

describe('Spotify artist capture', () => {
  it.each([
    { hasProfile: false, label: 'Start onboarding on Jovie' },
    { hasProfile: true, label: 'Open in Jovie' },
  ])(
    'opens the reviewed artist after $label',
    async ({ hasProfile, label }) => {
      const app = harness();
      app.setTab(spotifyTab);
      app.setOrigin('https://staging.jov.ie');
      app.fetchSummary.mockImplementation(async () =>
        Response.json(artistSummary(hasProfile))
      );
      await import('./sidepanel');
      await vi.waitFor(() => expect(button(label)?.disabled).toBe(false));

      const card = document.querySelector('.discovery-card');
      expect(card?.textContent).toContain('Spotify');
      expect(card?.querySelector('h2')?.textContent).toBe(artistName);
      expect(card?.textContent).toContain(artistUrl);
      expect(app.fetchSummary).toHaveBeenCalledWith(artistUrl);
      expect(app.createTab).not.toHaveBeenCalled();

      await click(label);
      await vi.waitFor(() => expect(app.createTab).toHaveBeenCalledOnce());
      const url = new URL(app.createTab.mock.calls[0]?.[0].url ?? '');
      expect(url.origin + url.pathname).toBe('https://staging.jov.ie/start');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        starter_prompt: `Help me set up my artist profile using ${artistUrl}`,
        spotify_url: artistUrl,
        artist_name: artistName,
      });
      expect(app.sendMessage).not.toHaveBeenCalled();
      expect(app.actionLog).not.toHaveBeenCalled();
    }
  );

  it('shows capture when returning after sign-in and refuses a stale account', async () => {
    const app = harness();
    app.setTab(spotifyTab);
    app.setSubject(null);
    app.fetchSummary.mockImplementation(async () =>
      Response.json(artistSummary(false))
    );
    await import('./sidepanel');
    await vi.waitFor(() => expect(button('Sign In')?.disabled).toBe(false));
    expect(app.fetchSummary).not.toHaveBeenCalled();

    app.setSubject('account-a');
    app.onActivated.dispatch({ windowId: 1, tabId: spotifyTab.id });
    await vi.waitFor(() =>
      expect(button('Start onboarding on Jovie')?.disabled).toBe(false)
    );

    app.setSubject(null);
    await click('Start onboarding on Jovie');
    await vi.waitFor(() => expect(button('Sign In')?.disabled).toBe(false));
    expect(app.createTab).not.toHaveBeenCalled();
  });
});

describe('side panel binding and recovery', () => {
  it('refreshes after tab activation and discards an older summary response', async () => {
    const app = harness();
    const first = deferred<Response>();
    app.fetchSummary.mockImplementationOnce(() => first.promise);
    await import('./sidepanel');
    await vi.waitFor(() =>
      expect(app.fetchSummary).toHaveBeenCalledWith(tabUrl)
    );
    app.setTab(nextTab);
    app.onActivated.dispatch({ windowId: 1, tabId: nextTab.id });
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Second page')
    );
    const stale = Response.json(summary('Stale title'));
    const decode = vi.spyOn(stale, 'json');
    first.resolve(stale);
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce());
    expect(document.querySelector('.rail-title')?.textContent).toBe(
      'Second page'
    );
    expect(document.body.textContent).not.toContain('Stale title');
  });

  it('offers Refresh signed out and refreshes when the active tab finishes navigation', async () => {
    const app = harness();
    app.setOrigin('https://staging.jov.ie');
    app.setSubject(null);
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await import('./sidepanel');
    await click('Sign In');
    expect(open).toHaveBeenCalledWith(
      'https://staging.jov.ie/sign-in',
      '_blank',
      'noopener,noreferrer'
    );
    open.mockRestore();
    await click('Refresh');
    await vi.waitFor(() => expect(app.fetchFlags).toHaveBeenCalledTimes(2));
    app.setSubject('account-a');
    app.onUpdated.dispatch(sameTab.id, { status: 'complete' }, sameTab);
    await vi.waitFor(() => expect(button('Autofill')?.disabled).toBe(false));
  });

  it('includes Retry after an API failure and renders the profileless setup link', async () => {
    const app = harness();
    app.setOrigin('http://localhost:3000');
    app.fetchFlags.mockRejectedValueOnce(new Error('Offline'));
    app.fetchSummary.mockResolvedValue(
      Response.json(summary('Setup', 'unsupported'))
    );
    await import('./sidepanel');
    await click('Retry');
    await vi.waitFor(() =>
      expect(document.querySelector('a')?.href).toBe(
        'http://localhost:3000/start'
      )
    );
    expect(document.querySelector('a')?.textContent).toBe(
      'Continue setup on Jovie'
    );
    expect(button('Autofill')).toBeUndefined();
  });

  it('guards Copy after a silent account switch', async () => {
    const app = harness();
    await import('./sidepanel');
    await vi.waitFor(() => expect(button('Copy')?.disabled).toBe(false));
    app.setSubject('account-b');
    await click('Copy');
    await vi.waitFor(() => expect(button('Retry')).toBeDefined());
    expect(app.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('rejects Copy after same-tab same-URL document replacement', async () => {
    const app = harness();
    await import('./sidepanel');
    await vi.waitFor(() => expect(button('Copy')?.disabled).toBe(false));
    app.setDocumentToken('document-after-reload');
    await click('Copy');
    await vi.waitFor(() => expect(button('Retry')).toBeDefined());
    expect(app.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('keeps Undo usable when telemetry fails and reports the partial fill', async () => {
    const app = harness();
    app.actionLog.mockRejectedValueOnce(new Error('Audit API offline'));
    await import('./sidepanel');
    await click('Autofill');
    await vi.waitFor(() => expect(app.actionLog).toHaveBeenCalledTimes(1));
    expect(document.body.textContent).toContain(
      '1 field filled. 2 not filled.'
    );
    await click('Undo');
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('1 field reverted.')
    );
    expect(app.sendMessage).toHaveBeenCalledWith(
      10,
      {
        type: 'jovie:undo',
        document: { documentToken: 'document-a', pageUrl: tabUrl },
        undoToken: 'undo-a',
      },
      { frameId: 0 }
    );
  });

  it.each(['succeeded', 'failed'])(
    'logs only the final confirmed-insert outcome: %s',
    async result => {
      const app = harness();
      app.setInsertSucceeds(result === 'succeeded');
      app.actionLog.mockRejectedValueOnce(new Error('Audit API offline'));
      await import('./sidepanel');
      await click('Insert');
      await vi.waitFor(() =>
        expect(button('Confirm Insert')?.disabled).toBe(false)
      );
      expect(app.actionLog).not.toHaveBeenCalled();
      await click('Confirm Insert');
      await vi.waitFor(() => expect(app.actionLog).toHaveBeenCalledTimes(1));
      expect(
        JSON.parse(String(app.actionLog.mock.calls[0]?.[0]?.body))
      ).toMatchObject({
        result,
        fieldId: 'release-title',
      });
      expect(document.body.textContent).toContain(
        result === 'succeeded'
          ? 'Release Title inserted.'
          : 'The focused field changed.'
      );
    }
  );

  it.each(['tab', 'URL', 'subject'])(
    'does not send Undo after a silent %s change',
    async changed => {
      const app = harness();
      await import('./sidepanel');
      await click('Autofill');
      await vi.waitFor(() => expect(button('Undo')?.disabled).toBe(false));
      if (changed === 'tab') app.setTab({ ...sameTab, id: 20 });
      if (changed === 'URL') app.setTab({ ...sameTab, url: nextUrl });
      if (changed === 'subject') app.setSubject(null);
      await click('Undo');
      await vi.waitFor(() => expect(button('Retry')).toBeDefined());
      expect(
        app.sendMessage.mock.calls.some(
          ([, message]) => message.type === 'jovie:undo'
        )
      ).toBe(false);
    }
  );
});

interface ChromeStorageArea {
  get(
    keys?: string | string[] | Record<string, unknown> | null
  ): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

interface ChromePermissionsApi {
  contains(permissions: { origins?: string[] }): Promise<boolean>;
  request(permissions: { origins?: string[] }): Promise<boolean>;
}

interface ChromeTabsTab {
  readonly id?: number;
  readonly windowId?: number;
  readonly active?: boolean;
  readonly title?: string;
  readonly url?: string;
  readonly pendingUrl?: string;
}

interface ChromeRuntimeMessageSender {
  readonly tab?: ChromeTabsTab;
}

interface ChromeSidePanelApi {
  open(options: { windowId: number }): Promise<void>;
  setPanelBehavior(options: { openPanelOnActionClick: boolean }): Promise<void>;
}

interface ChromeActionApi {
  onClicked: {
    addListener(callback: (tab: ChromeTabsTab) => void): void;
  };
}

interface ChromeEvent<Args extends unknown[]> {
  addListener(callback: (...args: Args) => void): void;
}

interface ChromeTabsApi {
  onActivated: ChromeEvent<[{ windowId: number; tabId: number }]>;
  onUpdated: ChromeEvent<
    [number, { url?: string; status?: 'loading' | 'complete' }, ChromeTabsTab]
  >;
  query(queryInfo: {
    active: boolean;
    currentWindow: boolean;
  }): Promise<ChromeTabsTab[]>;
  create(options: { url: string }): Promise<ChromeTabsTab>;
  sendMessage<Response = { ok: boolean; error?: string }>(
    tabId: number,
    message: unknown,
    options?: { frameId: number }
  ): Promise<Response>;
}

interface ChromeRuntimeApi {
  lastError?: {
    readonly message?: string;
  };
  onInstalled: {
    addListener(callback: () => void): void;
  };
  onMessage: {
    addListener(
      callback: (
        message: unknown,
        sender: ChromeRuntimeMessageSender,
        sendResponse: (response: unknown) => void
      ) => boolean | void
    ): void;
  };
}

interface ChromeGlobal {
  readonly action?: ChromeActionApi;
  readonly runtime?: ChromeRuntimeApi;
  readonly sidePanel?: ChromeSidePanelApi;
  readonly permissions?: ChromePermissionsApi;
  readonly storage?: {
    readonly local: ChromeStorageArea;
    readonly onChanged: ChromeEvent<[Record<string, unknown>, string]>;
  };
  readonly tabs?: ChromeTabsApi;
}

declare const chrome: ChromeGlobal | undefined;

declare global {
  interface GlobalThis {
    readonly chrome?: ChromeGlobal;
  }
}

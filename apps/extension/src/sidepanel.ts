import type {
  ExtensionEntityField,
  ExtensionEntitySummary,
  ExtensionFlagsResponse,
  ExtensionPrimaryActionKind,
  ExtensionSummaryResponse,
} from '@jovie/extension-contracts';
import { createArtistCaptureCard } from './artist-capture-card.js';
import type { AdapterResponse } from './content-adapters.js';
import {
  type FieldMutationResult,
  normalizePageUrl,
  type PageDocument,
} from './page-binding.js';
import {
  activateExtensionSessionCache,
  readCachedSummary,
  writeCachedSummary,
} from './session-cache.js';
import {
  DEFAULT_API_BASE_URL,
  fetchFlags,
  fetchSessionStatus,
  fetchSummary,
  getAuthenticatedSubject,
  getTabArtist,
  hasDomainPermission,
  openSignIn,
  requestDomainPermission,
  resolveActiveTab,
  resolveApiBaseUrl,
  reviewedSpotifyArtistHandoffUrl,
} from './sidepanel-access.js';

declare const chrome: ChromeGlobal | undefined;

const JOVIE_ICON_PATH =
  'm176.84,0l3.08.05c8.92,1.73,16.9,6.45,23.05,13.18,7.95,8.7,12.87,20.77,12.87,34.14s-4.92,25.44-12.87,34.14c-6.7,7.34-15.59,12.28-25.49,13.57h-.64s0,.01,0,.01h0c-22.2,0-42.3,8.84-56.83,23.13-14.5,14.27-23.49,33.99-23.49,55.77h0v.02c0,21.78,8.98,41.5,23.49,55.77,14.54,14.3,34.64,23.15,56.83,23.15v-.02h.01c22.2,0,42.3-8.84,56.83-23.13,14.51-14.27,23.49-33.99,23.49-55.77h0c0-17.55-5.81-33.75-15.63-46.82-10.08-13.43-24.42-23.61-41.05-28.62l-2.11-.64c4.36-2.65,8.34-5.96,11.84-9.78,9.57-10.47,15.5-24.89,15.5-40.77s-5.93-30.3-15.5-40.77c-1.44-1.57-2.95-3.06-4.55-4.44l7.67,1.58c40.44,8.35,75.81,30.3,100.91,60.75,24.66,29.91,39.44,68.02,39.44,109.5h0c0,48.05-19.81,91.55-51.83,123.05-31.99,31.46-76.19,50.92-125,50.92v.02h-.01c-48.79,0-93-19.47-125-50.94C19.81,265.54,0,222.04,0,173.99h0c0-48.05,19.81-91.56,51.83-123.05C83.84,19.47,128.04,0,176.84,0Z';

interface PendingInsert {
  readonly entityId: string;
  readonly fieldId: string;
  readonly targetLabel: string;
  readonly adapterId: string;
}

interface ActionBinding {
  readonly origin: string;
  readonly subject: string;
  readonly tabId: number;
  readonly document: PageDocument;
}

interface AppState {
  readonly flags: ExtensionFlagsResponse | null;
  readonly summary: ExtensionSummaryResponse | null;
  readonly origin: string;
  readonly currentTabId: number | null;
  readonly currentTabUrl: string | null;
  readonly currentTabTitle: string | null;
  readonly domainPermissionGranted: boolean;
  readonly selectedEntityId: string | null;
  readonly pendingInsert: PendingInsert | null;
  readonly statusMessage: string | null;
  readonly loading: boolean;
  readonly busy: boolean;
  readonly needsSetup: boolean;
  readonly binding: ActionBinding | null;
  readonly undoSnapshot: { binding: ActionBinding; token: string } | null;
}

const rootElement = document.querySelector<HTMLDivElement>('#app');

if (!rootElement) {
  throw new Error('Missing app root.');
}

const root = rootElement;

let state: AppState = {
  flags: null,
  summary: null,
  origin: DEFAULT_API_BASE_URL,
  currentTabId: null,
  currentTabUrl: null,
  currentTabTitle: null,
  domainPermissionGranted: false,
  selectedEntityId: null,
  pendingInsert: null,
  statusMessage: null,
  loading: true,
  busy: false,
  needsSetup: false,
  binding: null,
  undoSnapshot: null,
};

let loadGeneration = 0;
let panelWindowId: number | undefined;

function setState(partial: Partial<AppState>) {
  state = {
    ...state,
    ...partial,
  };
  render();
}

function getSelectedEntity() {
  if (!state.summary) return null;

  return (
    state.summary.entities.find(
      entity => entity.id === state.selectedEntityId
    ) ?? state.summary.suggestion
  );
}

function getPendingField() {
  const entity = getSelectedEntity();
  if (!entity || !state.pendingInsert) return null;
  if (entity.id !== state.pendingInsert.entityId) return null;

  return (
    entity.fields.find(field => field.id === state.pendingInsert?.fieldId) ??
    null
  );
}

function createLogoMark(size = 28) {
  const wrapper = document.createElement('div');
  wrapper.className = 'logo-mark';
  wrapper.innerHTML = `<svg viewBox="0 0 353.68 347.97" width="${size}" height="${size}" fill="currentColor" aria-hidden="true"><path d="${JOVIE_ICON_PATH}"></path></svg>`;
  return wrapper;
}

function createButton(
  label: string,
  variant: 'primary' | 'secondary' | 'ghost',
  onClick: () => void
) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `button button-${variant}`;
  button.textContent = label;
  button.disabled = state.loading || state.busy;
  button.addEventListener('click', onClick);
  return button;
}

function setupLink() {
  const link = document.createElement('a');
  link.className = 'button button-primary';
  link.href = new URL('/start', state.origin).href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Continue setup on Jovie';
  return link;
}

function resetAccountState(
  flags: ExtensionFlagsResponse | null,
  statusMessage: string | null
) {
  setState({
    flags,
    summary: null,
    selectedEntityId: null,
    pendingInsert: null,
    statusMessage,
    loading: false,
    binding: null,
    undoSnapshot: null,
  });
}

class ContextChanged extends Error {}

function assertCurrent(condition: unknown): asserts condition {
  if (!condition) throw new ContextChanged();
}

function sendToPage<Response>(tabId: number, message: Record<string, unknown>) {
  return chrome?.tabs?.sendMessage<Response>(tabId, message, { frameId: 0 });
}

async function getPageDocument(tabId: number, pageUrl: string) {
  const response = await sendToPage<Partial<PageDocument> & { ok: boolean }>(
    tabId,
    { type: 'jovie:get-document' }
  )?.catch(() => undefined);
  return response?.ok && response.pageUrl === pageUrl && response.documentToken
    ? { pageUrl, documentToken: response.documentToken }
    : null;
}

async function verifyAction(
  binding: ActionBinding,
  generation: number,
  write: boolean,
  entityId?: string
) {
  const { origin, subject, tabId, document: page } = binding;
  const flags = await fetchFlags(origin);
  assertCurrent(
    generation === loadGeneration && getAuthenticatedSubject(flags) === subject
  );
  const mode = getMatchingDomainMode(flags, new URL(page.pageUrl).hostname);
  assertCurrent(write ? mode === 'write' : mode !== 'off');

  let entity: ExtensionEntitySummary | undefined | null;
  if (entityId) {
    const summary = await fetchSummary(origin, {
      url: page.pageUrl,
      title: state.currentTabTitle,
    });
    assertCurrent(
      summary && summary !== 'signed_out' && summary.subject === subject
    );
    entity =
      summary.entities.find(candidate => candidate.id === entityId) ??
      (summary.suggestion?.id === entityId ? summary.suggestion : null);
    assertCurrent(entity);
  }

  const [activeOrigin, activeDocument] = await Promise.all([
    resolveApiBaseUrl(page.pageUrl),
    getPageDocument(tabId, page.pageUrl),
  ]);
  const tab = await resolveActiveTab();
  assertCurrent(
    generation === loadGeneration &&
      tab?.id === tabId &&
      !tab.pendingUrl &&
      normalizePageUrl(tab.url) === page.pageUrl &&
      activeOrigin === origin &&
      activeDocument?.documentToken === page.documentToken
  );
  return entity;
}

async function runAction(
  action: (binding: ActionBinding, generation: number) => Promise<void>
) {
  if (state.loading || state.busy) return;
  const binding = state.binding;
  if (!binding) {
    setState({ statusMessage: 'Refresh the page, then try again.' });
    return;
  }
  const generation = loadGeneration;
  setState({ busy: true, statusMessage: null });
  try {
    await action(binding, generation);
  } catch (error) {
    if (generation !== loadGeneration) return;
    const statusMessage =
      error instanceof Error
        ? error.message
        : 'Unable to complete this action.';
    if (error instanceof ContextChanged) {
      resetAccountState(null, 'The panel is out of date. Try again.');
    } else {
      setState({ statusMessage });
    }
  } finally {
    if (generation === loadGeneration) setState({ busy: false });
  }
}

async function logAction(
  apiBaseUrl: string,
  payload: {
    action: ExtensionPrimaryActionKind;
    entity: ExtensionEntitySummary;
    fieldId?: string;
    pageUrl: string | null;
    pageTitle: string | null;
    result: 'succeeded' | 'failed';
  }
) {
  if (!payload.pageUrl) {
    throw new Error('Missing page URL for the action log.');
  }

  const response = await fetch(`${apiBaseUrl}/api/extension/action-log`, {
    method: 'POST',
    credentials: 'include',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: payload.action,
      entityId: payload.entity.id,
      entityKind: payload.entity.kind,
      fieldId: payload.fieldId,
      pageUrl: payload.pageUrl,
      pageTitle: payload.pageTitle,
      result: payload.result,
    }),
  });

  if (!response.ok) {
    throw new Error('Unable to persist the action log.');
  }
}

function copyValue(label: string, value: string) {
  return runAction(async (binding, generation) => {
    await verifyAction(binding, generation, false);
    await navigator.clipboard.writeText(value);
    if (generation === loadGeneration) {
      setState({ statusMessage: `${label} copied.` });
    }
  });
}

function createCardImage(imageUrl: string | null, title: string) {
  const image = document.createElement('div');
  image.className = 'entity-image';

  if (imageUrl) {
    const img = document.createElement('img');
    img.src = imageUrl;
    img.alt = title;
    img.loading = 'lazy';
    image.appendChild(img);
    return image;
  }

  image.appendChild(createLogoMark(20));
  return image;
}

function renderShell(
  children: HTMLElement[],
  options: {
    readonly showPromptDock?: boolean;
    readonly showTopRail?: boolean;
  } = {}
) {
  root.innerHTML = '';

  const shell = document.createElement('div');
  shell.className = 'shell';
  const showPromptDock = options.showPromptDock ?? true;
  const showTopRail = options.showTopRail ?? true;
  if (!showTopRail) {
    shell.dataset.hasTopRail = 'false';
  }
  const isDockChild = (child: HTMLElement) =>
    child.classList.contains('action-tray') ||
    child.classList.contains('signed-out-actions');
  const contentChildren = children.filter(child => !isDockChild(child));
  const dockChildren = children.filter(isDockChild);
  const hasActionDock = dockChildren.length > 0;
  if (hasActionDock) {
    shell.dataset.hasActionDock = 'true';
  }

  if (showTopRail) {
    const header = document.createElement('header');
    header.className = 'top-rail';
    header.appendChild(createLogoMark());

    const railCopy = document.createElement('div');
    railCopy.className = 'top-rail-copy';

    const heading = document.createElement('p');
    heading.className = 'eyebrow';
    heading.textContent = 'Jovie';

    const status = document.createElement('h1');
    status.className = 'rail-title';
    status.textContent = state.summary?.context.statusLabel ?? 'Jovie';

    railCopy.append(heading, status);
    header.appendChild(railCopy);
    shell.appendChild(header);
  }

  const main = document.createElement('main');
  main.className = 'panel-scroll';
  for (const child of contentChildren) {
    main.appendChild(child);
  }

  shell.appendChild(main);
  const promptDock = showPromptDock
    ? renderPromptDock({ hasActionDock })
    : null;
  if (promptDock) {
    if (hasActionDock) {
      promptDock.classList.add('prompt-dock-stacked');
    }
    shell.appendChild(promptDock);
  }
  for (const child of dockChildren) {
    shell.appendChild(child);
  }
  root.appendChild(shell);
}

function renderLoading() {
  const section = document.createElement('section');
  section.className = 'section stack-md';

  for (let index = 0; index < 4; index += 1) {
    const skeleton = document.createElement('div');
    skeleton.className = 'card skeleton-card';
    section.appendChild(skeleton);
  }

  renderShell([section]);
}

function renderSignedOut() {
  const section = document.createElement('section');
  section.className = 'signed-out';

  const center = document.createElement('div');
  center.className = 'empty-hero';
  center.appendChild(createLogoMark(44));

  const title = document.createElement('h2');
  title.className = 'empty-title';
  title.textContent = 'Sign In To Continue';

  const body = document.createElement('p');
  body.className = 'empty-body';
  body.textContent =
    'Load artist context and fill supported fields from the active page.';

  center.append(title, body);
  section.appendChild(center);

  const footer = document.createElement('div');
  footer.className = 'signed-out-actions';
  footer.append(
    createButton('Sign In', 'primary', () => void openSignIn(state.origin)),
    createButton('Refresh', 'secondary', () => void load())
  );

  renderShell([section, footer], { showPromptDock: false, showTopRail: false });
}

function renderEmptyState(
  titleText: string,
  bodyText: string,
  action?: HTMLElement
) {
  const section = document.createElement('section');
  section.className = 'section';

  const hero = document.createElement('div');
  hero.className = 'empty-hero';
  hero.appendChild(createLogoMark(36));

  const title = document.createElement('h2');
  title.className = 'empty-title';
  title.textContent = titleText;

  const body = document.createElement('p');
  body.className = 'empty-body';
  body.textContent = bodyText;

  hero.append(title, body);
  if (action) hero.appendChild(action);
  section.appendChild(hero);
  renderShell([section]);
}

function renderSummaryCard(summary: ExtensionSummaryResponse) {
  const card = document.createElement('section');
  card.className = 'card stack-sm';

  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = 'Suggested for this page';

  const title = document.createElement('h2');
  title.className = 'section-title';
  title.textContent = summary.shellCopy.title;

  const body = document.createElement('p');
  body.className = 'section-body';
  body.textContent = summary.shellCopy.body;

  card.append(eyebrow, title, body);
  return card;
}

function renderCandidateCard(entity: ExtensionEntitySummary) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `entity-card${entity.id === state.selectedEntityId ? ' entity-card-active' : ''}`;
  button.disabled = state.loading || state.busy;
  button.addEventListener('click', () => {
    setState({
      selectedEntityId: entity.id,
      pendingInsert: null,
      statusMessage: null,
    });
  });

  const left = document.createElement('div');
  left.className = 'entity-card-left';
  left.appendChild(createCardImage(entity.imageUrl, entity.title));

  const copy = document.createElement('div');
  copy.className = 'entity-card-copy';

  const title = document.createElement('p');
  title.className = 'entity-card-title';
  title.textContent = entity.title;

  const subtitle = document.createElement('p');
  subtitle.className = 'entity-card-meta';
  subtitle.textContent =
    entity.metadataLine ?? entity.subtitle ?? 'Jovie entity';

  copy.append(title, subtitle);
  left.appendChild(copy);

  const action = document.createElement('span');
  action.className = 'entity-card-action';
  action.textContent = entity.primaryAction.label;

  button.append(left, action);
  return button;
}

function startInsertPreview(
  entity: ExtensionEntitySummary,
  field: ExtensionEntityField,
  preview: { targetLabel: string; adapterId: string }
) {
  setState({
    pendingInsert: {
      entityId: entity.id,
      fieldId: field.id,
      targetLabel: preview.targetLabel,
      adapterId: preview.adapterId,
    },
    statusMessage: null,
  });
}

function renderEntityDetail(entity: ExtensionEntitySummary) {
  const section = document.createElement('section');
  section.className = 'card stack-md';
  const canInsert =
    getMatchingDomainMode(state.flags, state.summary?.context.host ?? '') ===
    'write';

  const header = document.createElement('div');
  header.className = 'entity-detail-header';
  header.appendChild(createCardImage(entity.imageUrl, entity.title));

  const headerCopy = document.createElement('div');
  headerCopy.className = 'stack-xs';

  const title = document.createElement('h3');
  title.className = 'entity-detail-title';
  title.textContent = entity.title;

  const subtitle = document.createElement('p');
  subtitle.className = 'entity-card-meta';
  subtitle.textContent =
    entity.subtitle ?? entity.metadataLine ?? 'Selected entity';
  headerCopy.append(title, subtitle);
  header.appendChild(headerCopy);
  section.appendChild(header);

  const fields = document.createElement('div');
  fields.className = 'field-list';

  for (const field of entity.fields) {
    const row = document.createElement('div');
    row.className = 'field-row';

    const copyBlock = document.createElement('div');
    copyBlock.className = 'field-copy';

    const label = document.createElement('p');
    label.className = 'field-label';
    label.textContent = field.label;

    const value = document.createElement('p');
    value.className = 'field-value';
    value.textContent = field.value;

    copyBlock.append(label, value);
    row.appendChild(copyBlock);

    const actions = document.createElement('div');
    actions.className = 'field-actions';

    actions.appendChild(
      createButton('Copy', 'ghost', async () => {
        await copyValue(field.label, field.value);
      })
    );

    if (canInsert) {
      actions.appendChild(
        createButton(
          'Insert',
          'ghost',
          () =>
            void runAction(async (binding, generation) => {
              await verifyAction(binding, generation, true);
              const preview = await sendToPage<AdapterResponse>(binding.tabId, {
                type: 'jovie:get-insert-preview',
                document: binding.document,
              });
              if (generation !== loadGeneration) return;
              if (!preview?.ok) {
                throw new Error(
                  preview?.error ?? 'Unable to preview this insert.'
                );
              }
              startInsertPreview(entity, field, preview);
            })
        )
      );
    }

    row.appendChild(actions);
    fields.appendChild(row);
  }

  section.appendChild(fields);
  return section;
}

async function openArtistHandoff(
  handoffUrl: string,
  summary: ExtensionSummaryResponse,
  generation: number
) {
  const { origin, currentTabId, currentTabUrl } = state;
  if (
    state.loading ||
    state.busy ||
    state.summary !== summary ||
    generation !== loadGeneration ||
    currentTabId === null ||
    !chrome?.tabs
  ) {
    return;
  }

  setState({ busy: true, statusMessage: null });
  try {
    const [flags, activeOrigin] = await Promise.all([
      fetchFlags(origin),
      resolveApiBaseUrl(currentTabUrl),
    ]);
    const tab = await resolveActiveTab();
    if (generation !== loadGeneration) return;
    if (
      getAuthenticatedSubject(flags) !== summary.subject ||
      activeOrigin !== origin ||
      tab?.id !== currentTabId ||
      tab.pendingUrl ||
      normalizePageUrl(tab.url) !== currentTabUrl
    ) {
      void load();
      return;
    }
    await chrome.tabs.create({ url: handoffUrl });
  } catch {
    if (generation === loadGeneration) {
      setState({ statusMessage: 'Unable to open Jovie. Try again.' });
    }
  } finally {
    if (generation === loadGeneration) setState({ busy: false });
  }
}

function renderDiscovery(summary: ExtensionSummaryResponse) {
  const artist = summary.discoverySuggestions[0];
  if (!artist) return null;
  const handoffUrl = reviewedSpotifyArtistHandoffUrl(
    artist,
    state.currentTabUrl,
    state.origin
  );
  if (!handoffUrl) return null;
  const generation = loadGeneration;

  return createArtistCaptureCard(
    artist,
    createButton(
      artist.hasProfile ? 'Open in Jovie' : 'Start onboarding on Jovie',
      'primary',
      () => void openArtistHandoff(handoffUrl, summary, generation)
    )
  );
}

function renderPreviewCard(
  entity: ExtensionEntitySummary,
  field: ExtensionEntityField
) {
  const card = document.createElement('section');
  card.className = 'card stack-sm preview-card';

  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = 'Preview';

  const title = document.createElement('h3');
  title.className = 'section-title';
  title.textContent = `Insert ${field.label}`;

  const body = document.createElement('p');
  body.className = 'section-body';
  body.textContent = `Jovie will insert this value from ${entity.title} into ${state.pendingInsert?.targetLabel ?? 'the approved field'} using the ${state.pendingInsert?.adapterId ?? 'active'} adapter.`;

  const diff = document.createElement('div');
  diff.className = 'preview-diff';

  const diffLabel = document.createElement('p');
  diffLabel.className = 'field-label';
  diffLabel.textContent = field.label;

  const diffValue = document.createElement('p');
  diffValue.className = 'preview-value';
  diffValue.textContent = field.value;

  diff.append(diffLabel, diffValue);
  card.append(eyebrow, title, body, diff);
  return card;
}

function renderPermissionCard(host: string) {
  const card = document.createElement('section');
  card.className = 'card stack-sm permission-card';

  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = 'Enable domain';

  const title = document.createElement('h3');
  title.className = 'section-title';
  title.textContent = `Enable Jovie on ${host}`;

  const body = document.createElement('p');
  body.className = 'section-body';
  body.textContent =
    'Grant access for this domain so Jovie can safely read the page and show release metadata for this workflow.';

  const actions = document.createElement('div');
  actions.className = 'permission-actions';
  actions.appendChild(
    createButton('Enable Domain', 'primary', async () => {
      const generation = loadGeneration;
      const granted = await requestDomainPermission(state.currentTabUrl).catch(
        () => false
      );
      if (generation !== loadGeneration) return;
      if (granted) {
        void load();
      } else {
        setState({ statusMessage: 'Domain access was not granted.' });
      }
    })
  );

  card.append(eyebrow, title, body, actions);
  return card;
}

function renderPromptDock({
  hasActionDock,
}: {
  readonly hasActionDock: boolean;
}) {
  if (!state.statusMessage && !state.flags?.chatPromptEnabled) {
    return null;
  }

  if (hasActionDock && !state.statusMessage) {
    return null;
  }

  const dock = document.createElement('div');
  dock.className = 'prompt-dock';

  if (state.statusMessage) {
    const status = document.createElement('p');
    status.className = 'status-message';
    status.textContent = state.statusMessage;
    dock.appendChild(status);
  }

  if (state.flags?.chatPromptEnabled && !hasActionDock) {
    const prompt = document.createElement('button');
    prompt.type = 'button';
    prompt.className = 'prompt-button';
    prompt.textContent = 'Ask Jovie about this page';
    prompt.addEventListener('click', () => {
      setState({
        statusMessage:
          'Chat expansion is the next layer. The prompt dock is already wired into the shell.',
      });
    });

    dock.appendChild(prompt);
  }

  return dock;
}

function mutationStatus(
  result: FieldMutationResult,
  verb: 'filled' | 'reverted'
) {
  const { appliedCount, skippedCount } = result;
  const status = `${appliedCount} ${appliedCount === 1 ? 'field' : 'fields'} ${verb}.`;
  if (appliedCount === 0 && result.error) {
    return `${status} ${result.error}`;
  }
  return skippedCount ? `${status} ${skippedCount} not ${verb}.` : status;
}

function fillEntity(entityId: string, pending?: PendingInsert) {
  const pageTitle = state.currentTabTitle;
  return runAction(async (binding, generation) => {
    const entity = await verifyAction(binding, generation, true, entityId);
    if (!entity) throw new Error('That Jovie item is no longer available.');
    const field = entity.fields.find(
      candidate => candidate.id === pending?.fieldId
    );
    assertCurrent(
      !pending || (field && field.value === getPendingField()?.value)
    );
    const message =
      pending && field
        ? {
            type: 'jovie:insert-text',
            value: field.value,
            adapterId: pending.adapterId,
            targetLabel: pending.targetLabel,
          }
        : {
            type: 'jovie:autofill',
            fields: entity.fields.map(({ label, value }) => ({ label, value })),
          };
    const response = await sendToPage<FieldMutationResult | AdapterResponse>(
      binding.tabId,
      { ...message, document: binding.document }
    )?.catch(() => undefined);
    if (generation !== loadGeneration) return;
    if (response && !pending && 'appliedCount' in response) {
      const { appliedCount, undoToken } = response;
      setState({
        statusMessage: mutationStatus(response, 'filled'),
        undoSnapshot:
          appliedCount > 0
            ? undoToken
              ? { binding, token: undoToken }
              : null
            : state.undoSnapshot,
      });
    } else if (field && response?.ok) {
      setState({
        pendingInsert: null,
        statusMessage: `${field.label} inserted.`,
      });
    } else {
      setState({
        statusMessage:
          (response && !response.ok && response.error) ||
          'Unable to fill this page.',
      });
    }
    void logAction(binding.origin, {
      action: 'insert',
      entity,
      ...(field ? { fieldId: field.id } : {}),
      pageUrl: binding.document.pageUrl,
      pageTitle,
      result: response?.ok ? 'succeeded' : 'failed',
    }).catch(() => {});
  });
}

function undoAutofill() {
  const snapshot = state.undoSnapshot;
  if (!snapshot) return;

  return runAction(async (binding, generation) => {
    assertCurrent(snapshot.binding === binding);
    await verifyAction(binding, generation, true);
    const response = await sendToPage<FieldMutationResult>(binding.tabId, {
      type: 'jovie:undo',
      document: binding.document,
      undoToken: snapshot.token,
    });
    if (generation !== loadGeneration) return;
    if (!response) throw new Error('Unable to undo autofill.');
    setState({
      undoSnapshot: null,
      statusMessage: mutationStatus(response, 'reverted'),
    });
  });
}

function getMatchingDomainMode(
  flags: ExtensionFlagsResponse | null,
  host: string
) {
  return (
    flags?.domains.find(
      domain => host === domain.host || host.endsWith(`.${domain.host}`)
    )?.mode ?? 'off'
  );
}

function beginLoad() {
  loadGeneration += 1;
  setState({
    flags: null,
    summary: null,
    selectedEntityId: null,
    pendingInsert: null,
    statusMessage: null,
    loading: true,
    busy: false,
    needsSetup: false,
    binding: null,
    undoSnapshot: null,
  });
  return loadGeneration;
}

async function load() {
  const generation = beginLoad();
  const storage = chrome?.storage?.local;

  try {
    const tab = await resolveActiveTab();
    if (generation !== loadGeneration) return;
    panelWindowId = tab?.windowId;
    if (tab?.pendingUrl) return;
    const tabId = tab?.id ?? null;
    const currentTab = {
      url: normalizePageUrl(tab?.url),
      title: tab?.title ?? null,
    };
    const [origin, domainPermissionGranted] = await Promise.all([
      resolveApiBaseUrl(currentTab.url),
      hasDomainPermission(currentTab.url),
    ]);
    if (generation !== loadGeneration) return;
    setState({
      origin,
      currentTabId: tabId,
      currentTabUrl: currentTab.url,
      currentTabTitle: currentTab.title,
      domainPermissionGranted,
    });
    const flags = await fetchFlags(origin);
    if (generation !== loadGeneration) return;
    const subject = getAuthenticatedSubject(flags);
    const showSignedOut = () => {
      void activateExtensionSessionCache(storage, origin, null).catch(() => {});
      resetAccountState({ ...flags, signedIn: false, subject: null }, null);
    };

    if (!flags.signedIn) {
      showSignedOut();
      return;
    }

    if (!subject) {
      throw new Error('Unable to validate the current Jovie session.');
    }

    const artist = getTabArtist(currentTab.url);
    const scope =
      currentTab.url && !artist
        ? { origin, subject, tabUrl: currentTab.url }
        : null;
    await activateExtensionSessionCache(storage, origin, subject).catch(
      () => {}
    );
    const cachedSummary = scope
      ? await readCachedSummary(storage, scope).catch(() => null)
      : null;
    if (generation !== loadGeneration) return;
    if (cachedSummary?.status === 'ready') {
      setState({
        flags,
        summary: cachedSummary,
        selectedEntityId:
          cachedSummary.suggestion?.id ?? cachedSummary.entities[0]?.id ?? null,
      });
    }

    const summaryResult = await fetchSummary(
      origin,
      artist ? { ...currentTab, url: artist.artistUrl } : currentTab
    );
    if (generation !== loadGeneration) return;

    if (
      summaryResult === 'signed_out' ||
      summaryResult?.status === 'signed_out'
    ) {
      showSignedOut();
      return;
    }

    if (summaryResult && summaryResult.subject !== subject) {
      throw new Error('Unable to validate the current Jovie session.');
    }

    let needsSetup = false;
    if (!summaryResult || summaryResult.status === 'unsupported') {
      const status = await fetchSessionStatus(origin);
      if (generation !== loadGeneration) return;
      if (!status.signedIn) {
        showSignedOut();
        return;
      }
      needsSetup = status.profile === null;
    }

    const page =
      summaryResult?.status === 'ready' &&
      domainPermissionGranted &&
      tabId !== null &&
      scope
        ? await getPageDocument(tabId, scope.tabUrl)
        : null;
    if (generation !== loadGeneration) return;
    if (scope && summaryResult?.status === 'ready') {
      void writeCachedSummary(storage, scope, summaryResult).catch(() => {});
    }
    setState({
      flags,
      summary: summaryResult,
      needsSetup,
      binding:
        tabId !== null && page
          ? { origin, subject, tabId, document: page }
          : null,
      selectedEntityId:
        summaryResult?.suggestion?.id ?? summaryResult?.entities[0]?.id ?? null,
      loading: false,
    });
  } catch (error) {
    if (generation !== loadGeneration) return;
    resetAccountState(
      null,
      error instanceof Error ? error.message : 'Unable to load the extension.'
    );
  }
}

function renderReady(summary: ExtensionSummaryResponse) {
  if (summary.status === 'ready' && summary.context.pageKind === 'discovery') {
    const discovery = renderDiscovery(summary);
    if (discovery) {
      renderShell([discovery]);
    } else {
      renderEmptyState(
        'Unable to review this artist',
        'Refresh the panel to load this Spotify artist again.',
        createButton('Refresh', 'primary', () => void load())
      );
    }
    return;
  }

  if (summary.status === 'unsupported') {
    renderEmptyState(summary.shellCopy.title, summary.shellCopy.body);
    return;
  }

  if (summary.status === 'no_match') {
    renderEmptyState(summary.shellCopy.title, summary.shellCopy.body);
    return;
  }

  const domainMode = getMatchingDomainMode(state.flags, summary.context.host);
  if (domainMode === 'off') {
    renderEmptyState(
      'This Domain Is Turned Off',
      'Jovie has this workflow disabled right now. Your context is safe, but insert actions are unavailable.'
    );
    return;
  }

  const children: HTMLElement[] = [renderSummaryCard(summary)];

  if (!state.domainPermissionGranted) {
    children.push(renderPermissionCard(summary.context.host));
    renderShell(children);
    return;
  }

  const candidateList = document.createElement('section');
  candidateList.className = 'stack-sm';

  const listTitle = document.createElement('p');
  listTitle.className = 'eyebrow';
  listTitle.textContent = 'Entities';
  candidateList.appendChild(listTitle);

  for (const entity of summary.entities) {
    candidateList.appendChild(renderCandidateCard(entity));
  }

  children.push(candidateList);

  const selectedEntity = getSelectedEntity();
  const pendingField = getPendingField();

  if (selectedEntity) {
    if (pendingField) {
      children.push(renderPreviewCard(selectedEntity, pendingField));
    }

    children.push(renderEntityDetail(selectedEntity));

    const actionTray = document.createElement('section');
    actionTray.className = 'action-tray';

    const primaryField = selectedEntity.fields[0] ?? null;

    if (pendingField && state.currentTabId !== null && domainMode === 'write') {
      actionTray.appendChild(
        createButton('Confirm Insert', 'primary', () => {
          if (state.pendingInsert)
            void fillEntity(selectedEntity.id, state.pendingInsert);
        })
      );

      actionTray.appendChild(
        createButton('Cancel', 'secondary', () => {
          setState({ pendingInsert: null, statusMessage: null });
        })
      );
    } else if (domainMode === 'write' && state.currentTabId !== null) {
      actionTray.appendChild(
        createButton(
          'Autofill',
          'primary',
          () => void fillEntity(selectedEntity.id)
        )
      );

      if (state.undoSnapshot) {
        actionTray.appendChild(
          createButton('Undo', 'secondary', () => void undoAutofill())
        );
      }
    }

    if (primaryField) {
      actionTray.appendChild(
        createButton('Copy', 'secondary', async () => {
          await copyValue(primaryField.label, primaryField.value);
        })
      );
    }

    if (actionTray.childElementCount > 0) {
      actionTray.dataset.actionCount = String(actionTray.childElementCount);
      children.push(actionTray);
    }
  }

  renderShell(children);
}

function render() {
  if (state.loading && !state.summary) {
    renderLoading();
    return;
  }

  if (!state.flags?.signedIn) {
    if (!state.flags && state.statusMessage) {
      renderEmptyState(
        'Unable To Load Jovie',
        state.statusMessage,
        createButton('Retry', 'primary', () => void load())
      );
      return;
    }

    renderSignedOut();
    return;
  }

  if (state.needsSetup) {
    renderEmptyState(
      'Finish setting up your profile',
      'Set up your profile on Jovie, then return here to autofill.',
      setupLink()
    );
    return;
  }

  const selectedSummary = state.summary;
  if (!selectedSummary) {
    renderEmptyState(
      'Jovie is standing by',
      'Open a supported page to load your context.'
    );
    return;
  }

  renderReady(selectedSummary);
}

chrome?.tabs?.onActivated.addListener(({ windowId }) => {
  if (panelWindowId === undefined || windowId === panelWindowId) void load();
});

chrome?.tabs?.onUpdated.addListener((_tabId, change, tab) => {
  if (
    !tab.active ||
    (panelWindowId !== undefined && tab.windowId !== panelWindowId)
  )
    return;
  if (change.url !== undefined || change.status === 'complete') {
    void load();
  } else if (change.status === 'loading') {
    beginLoad();
  }
});

chrome?.storage?.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && 'apiBaseUrl' in changes) void load();
});

void load();

'use client';

// @coverage-via apps/web/tests/unit/dashboard/ContactsTable.test.tsx

import { useCallback, useSyncExternalStore } from 'react';
import { toast } from '@/components/feedback';
import { sanitizeContactInput } from '@/lib/contacts/validation';
import type { DashboardContact, DashboardContactInput } from '@/types/contacts';

export type DraftInput = DashboardContactInput & {
  personName: string;
  companyName: string;
  email: string;
  phone: string;
};

export interface Draft {
  readonly key: string;
  readonly input: DraftInput;
  readonly submitted?: DashboardContactInput;
  readonly savedId?: string;
  readonly saving?: boolean;
  readonly error?: string;
  readonly retry?: boolean;
}

// Client-session state survives route transitions, including an in-flight
// request. The server snapshot never contains draft data.
const drafts = new Map<string, Draft>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getServerSnapshot = () => undefined;

function setDraft(profileId: string, draft?: Draft) {
  if (draft) drafts.set(profileId, draft);
  else drafts.delete(profileId);
  for (const listener of listeners) listener();
}

function hasContent(input: DraftInput) {
  return (
    [
      input.personName,
      input.companyName,
      input.email,
      input.phone,
      input.customLabel,
    ].some(value => value?.trim()) ||
    input.role !== 'bookings' ||
    input.territories.length > 0
  );
}

export function useContactDraft(
  profileId: string,
  sortOrder: number,
  save: (
    input: DashboardContactInput,
    creationId?: string
  ) => Promise<DashboardContact>,
  onSaved: (id: string) => void,
  focusAdd: () => void
) {
  const getSnapshot = useCallback(() => drafts.get(profileId), [profileId]);
  const draft = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function start() {
    if (getSnapshot()) return;
    setDraft(profileId, {
      key: crypto.randomUUID(),
      input: {
        profileId,
        role: 'bookings',
        territories: [],
        sortOrder,
        personName: '',
        companyName: '',
        email: '',
        phone: '',
      },
    });
  }

  function update(patch: Partial<DraftInput>) {
    const current = getSnapshot();
    if (!current) return;
    setDraft(profileId, {
      ...current,
      input: { ...current.input, ...patch },
      error: current.retry ? current.error : undefined,
    });
  }

  function cancel(refocus: () => void) {
    const current = getSnapshot();
    if (!current || current.saving) return;
    setDraft(profileId);
    focusAdd();
    if (hasContent(current.input) || current.submitted) {
      toast('Contact draft discarded', {
        action: {
          label: 'Undo',
          onClick: event => {
            // Let the toast restore its prior focus before the row refocuses.
            event.currentTarget.blur();
            if (!getSnapshot()) setDraft(profileId, current);
            refocus();
          },
        },
      });
    }
  }

  async function commit(reason: 'exit' | 'submit') {
    const current = getSnapshot();
    if (!current || current.saving || (current.retry && reason === 'exit'))
      return;
    if (!hasContent(current.input) && !current.submitted && !current.savedId) {
      setDraft(profileId);
      if (reason === 'submit') focusAdd();
      return;
    }

    let validated: DashboardContactInput;
    try {
      validated = sanitizeContactInput({
        ...current.input,
        id: current.savedId,
      });
    } catch (error) {
      setDraft(profileId, {
        ...current,
        error:
          error instanceof Error
            ? error.message
            : 'Check your contact details.',
      });
      return;
    }

    const submitted = current.savedId
      ? undefined
      : (current.submitted ?? validated);
    setDraft(profileId, {
      ...current,
      submitted,
      saving: true,
      error: undefined,
    });
    let savedId = current.savedId;
    try {
      if (submitted) {
        const saved = await save(submitted, current.key);
        savedId = saved.id;
      }
      if (
        current.savedId ||
        (current.submitted &&
          JSON.stringify(current.submitted) !== JSON.stringify(validated))
      ) {
        const saved = await save({ ...validated, id: savedId });
        savedId = saved.id;
      }
    } catch {
      const latest = getSnapshot();
      if (latest?.key !== current.key) return;
      setDraft(profileId, {
        ...latest,
        savedId,
        submitted: savedId ? undefined : submitted,
        saving: false,
        retry: true,
        error: 'Contact could not be saved. Check your connection and retry.',
      });
      return;
    }

    const latest = getSnapshot();
    if (latest?.key !== current.key || !savedId) return;
    if (latest.input !== current.input) {
      setDraft(profileId, {
        ...latest,
        saving: false,
        retry: false,
        submitted: undefined,
        savedId,
        error: 'New edits are unsaved.',
      });
      return;
    }

    setDraft(profileId);
    onSaved(savedId);
    if (
      reason === 'submit' &&
      document.activeElement?.closest('[data-contact-draft-row]')
    )
      focusAdd();
    toast.success(current.savedId ? 'Contact saved' : 'Contact added');
  }

  return { draft, start, update, cancel, commit };
}

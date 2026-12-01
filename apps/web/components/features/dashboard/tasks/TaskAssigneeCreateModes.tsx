'use client';

import { Button, Input, PlainButton } from '@jovie/ui';
import { Copy } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from '@/components/feedback';
import {
  useCreateCreatorAgentMutation,
  useCreateTaskCollaboratorMutation,
} from '@/lib/queries/useTaskAssigneeMutations';
import { formatCreatorAgentKind } from '@/lib/tasks/flow-routing';
import type {
  CreatorAgentKind,
  TaskAssigneeSelection,
} from '@/lib/tasks/types';
import { cn } from '@/lib/utils';

const AGENT_KIND_OPTIONS: ReadonlyArray<readonly [CreatorAgentKind, string]> = [
  ['claude_code', 'Claude Code'],
  ['codex', 'Codex'],
  ['cursor', 'Cursor'],
  ['chatgpt', 'ChatGPT'],
  ['grok', 'Grok'],
  ['webhook', 'Webhook'],
];

const QUICK_ROLE_PRESETS = [
  'Graphic Designer',
  'Video Editor',
  'Mix Engineer',
  'Manager',
] as const;

export function TaskAssigneeCreateModes({
  submode,
  setSubmode,
  onSelect,
  onOpenChange,
}: Readonly<{
  submode: 'list' | 'add-agent' | 'add-person' | 'token';
  setSubmode: (mode: 'list' | 'add-agent' | 'add-person' | 'token') => void;
  onSelect: (selection: TaskAssigneeSelection) => void;
  onOpenChange: (open: boolean) => void;
}>) {
  const [agentName, setAgentName] = useState('');
  const [agentKind, setAgentKind] = useState<CreatorAgentKind>('claude_code');
  const [agentRole, setAgentRole] = useState('');
  const [agentWebhook, setAgentWebhook] = useState('');
  const [createdAgentToken, setCreatedAgentToken] = useState<{
    readonly name: string;
    readonly token: string;
  } | null>(null);
  const [personName, setPersonName] = useState('');
  const [personRole, setPersonRole] = useState('Graphic Designer');
  const [personEmail, setPersonEmail] = useState('');
  const createAgentMutation = useCreateCreatorAgentMutation();
  const createCollaboratorMutation = useCreateTaskCollaboratorMutation();

  const handleCreateAgent = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = agentName.trim();
    if (!trimmedName) return;
    try {
      const result = await createAgentMutation.mutateAsync({
        name: trimmedName,
        kind: agentKind,
        roleLabel: agentRole.trim() || null,
        webhookUrl: agentWebhook.trim() || null,
      });
      onSelect({
        assigneeKind: 'agent',
        assigneeAgentId: result.agent.id,
        label: result.agent.name,
        roleLabel:
          result.agent.roleLabel ?? formatCreatorAgentKind(result.agent.kind),
      });
      setCreatedAgentToken({ name: result.agent.name, token: result.apiToken });
      setAgentName('');
      setAgentRole('');
      setAgentWebhook('');
      setSubmode('token');
      toast.success(`Connected ${result.agent.name} and assigned task`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't connect agent"
      );
    }
  };

  const handleCreatePerson = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = personName.trim();
    const trimmedRole = personRole.trim();
    if (!trimmedName || !trimmedRole) return;
    try {
      const contact = await createCollaboratorMutation.mutateAsync({
        name: trimmedName,
        roleLabel: trimmedRole,
        email: personEmail.trim() || undefined,
      });
      onSelect({
        assigneeKind: 'contact',
        assigneeContactPersonId: contact.id,
        label: contact.name,
        roleLabel: contact.roleLabel,
      });
      setPersonName('');
      setPersonEmail('');
      onOpenChange(false);
      toast.success(`Added ${contact.name} (${contact.roleLabel})`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't add collaborator"
      );
    }
  };

  if (submode === 'add-agent') {
    return (
      <form onSubmit={handleCreateAgent} className='space-y-2 p-1.5'>
        <p className='text-xs font-semibold text-primary-token'>
          Connect Your Agent
        </p>
        <Input
          value={agentName}
          onChange={e => setAgentName(e.target.value)}
          placeholder='Agent name'
          aria-label='Agent Name'
          size='sm'
          required
        />
        <div className='flex flex-wrap gap-1'>
          {AGENT_KIND_OPTIONS.map(([kind, label]) => (
            <PlainButton
              key={kind}
              onClick={() => {
                setAgentKind(kind);
                if (!agentName.trim()) setAgentName(label);
              }}
              className={cn(
                'rounded-full border px-2 py-0.5 text-3xs transition-colors',
                agentKind === kind
                  ? 'border-accent-blue bg-accent-blue-subtle text-primary-token'
                  : 'border-subtle text-secondary-token hover:text-primary-token'
              )}
            >
              {label}
            </PlainButton>
          ))}
        </div>
        <Input
          value={agentRole}
          onChange={e => setAgentRole(e.target.value)}
          placeholder='Optional role'
          aria-label='Agent Role'
          size='sm'
        />
        <Input
          value={agentWebhook}
          onChange={e => setAgentWebhook(e.target.value)}
          placeholder='Optional webhook address'
          aria-label='Agent Webhook URL'
          size='sm'
        />
        <div className='flex items-center justify-end gap-1.5 pt-1'>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => setSubmode('list')}
          >
            Back
          </Button>
          <Button
            type='submit'
            size='sm'
            disabled={createAgentMutation.isPending || !agentName.trim()}
          >
            Connect
          </Button>
        </div>
      </form>
    );
  }

  if (submode === 'token' && createdAgentToken) {
    return (
      <div className='space-y-2 p-1.5'>
        <p className='text-xs font-semibold text-primary-token'>
          {createdAgentToken.name} Connected
        </p>
        <p className='text-3xs leading-relaxed text-secondary-token'>
          Copy this bearer token once. The agent reads its task list and posts
          progress on the same route.
        </p>
        <div className='flex items-center gap-1 rounded-md border border-subtle bg-surface-1 px-2 py-1.5'>
          <code className='min-w-0 flex-1 truncate text-3xs text-primary-token'>
            {createdAgentToken.token}
          </code>
          <PlainButton
            aria-label='Copy Agent Token'
            onClick={() => {
              void navigator.clipboard
                ?.writeText(createdAgentToken.token)
                .then(() => toast.success('Agent token copied'));
            }}
            className='inline-flex h-6 w-6 min-h-10 min-w-10 shrink-0 items-center justify-center rounded text-secondary-token hover:bg-surface-2 hover:text-primary-token'
          >
            <Copy className='h-3.5 w-3.5' />
          </PlainButton>
        </div>
        <div className='flex justify-end'>
          <Button
            type='button'
            size='sm'
            onClick={() => {
              setCreatedAgentToken(null);
              onOpenChange(false);
            }}
          >
            Done
          </Button>
        </div>
      </div>
    );
  }

  if (submode === 'add-person') {
    return (
      <form onSubmit={handleCreatePerson} className='space-y-2 p-1.5'>
        <p className='text-xs font-semibold text-primary-token'>
          Add Collaborator
        </p>
        <Input
          value={personName}
          onChange={e => setPersonName(e.target.value)}
          placeholder='Name'
          aria-label='Collaborator Name'
          size='sm'
          required
        />
        <div className='flex flex-wrap gap-1'>
          {QUICK_ROLE_PRESETS.map(preset => (
            <PlainButton
              key={preset}
              onClick={() => setPersonRole(preset)}
              className={cn(
                'rounded-full border px-2 py-0.5 text-3xs transition-colors',
                personRole === preset
                  ? 'border-accent-blue bg-accent-blue-subtle text-primary-token'
                  : 'border-subtle text-secondary-token hover:text-primary-token'
              )}
            >
              {preset}
            </PlainButton>
          ))}
        </div>
        <Input
          value={personRole}
          onChange={e => setPersonRole(e.target.value)}
          placeholder='Role'
          aria-label='Collaborator Role'
          size='sm'
          required
        />
        <Input
          type='email'
          value={personEmail}
          onChange={e => setPersonEmail(e.target.value)}
          placeholder='Optional email'
          aria-label='Collaborator Email'
          size='sm'
        />
        <div className='flex items-center justify-end gap-1.5 pt-1'>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            onClick={() => setSubmode('list')}
          >
            Back
          </Button>
          <Button
            type='submit'
            size='sm'
            disabled={
              createCollaboratorMutation.isPending ||
              !personName.trim() ||
              !personRole.trim()
            }
          >
            Add & Assign
          </Button>
        </div>
      </form>
    );
  }

  return null;
}

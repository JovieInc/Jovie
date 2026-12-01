'use client';

import {
  PlainButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
  UserAvatar,
} from '@jovie/ui';
import { Bot, Check, Plus, Search, Sparkles, UserPlus } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { formatCreatorAgentKind } from '@/lib/tasks/flow-routing';
import type {
  TaskAssigneeDirectory,
  TaskAssigneeSelection,
} from '@/lib/tasks/types';
import { cn } from '@/lib/utils';
import { TaskAssigneeCreateModes } from './TaskAssigneeCreateModes';

interface PickerOption {
  readonly key: string;
  readonly group: 'core' | 'agents' | 'people';
  readonly label: string;
  readonly subtitle: string | null;
  readonly statusDot?: 'connected' | 'paused' | 'disconnected';
  readonly selection: TaskAssigneeSelection;
  readonly searchText: string;
}

function isSameSelection(
  current: TaskAssigneeSelection,
  candidate: TaskAssigneeSelection
): boolean {
  if (current.assigneeKind !== candidate.assigneeKind) return false;
  if (candidate.assigneeKind === 'agent') {
    return current.assigneeAgentId === candidate.assigneeAgentId;
  }
  if (candidate.assigneeKind === 'contact') {
    return (
      current.assigneeContactPersonId === candidate.assigneeContactPersonId
    );
  }
  if (candidate.assigneeKind === 'human') {
    return (
      (current.assigneeUserId ?? null) === (candidate.assigneeUserId ?? null)
    );
  }
  return true;
}

export interface TaskAssigneePickerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly value: TaskAssigneeSelection;
  readonly directory: TaskAssigneeDirectory | undefined;
  readonly onSelect: (selection: TaskAssigneeSelection) => void;
  readonly trigger: ReactNode;
  readonly align?: 'start' | 'end';
}

export function TaskAssigneePicker({
  open,
  onOpenChange,
  value,
  directory,
  onSelect,
  trigger,
  align = 'start',
}: Readonly<TaskAssigneePickerProps>) {
  const [query, setQuery] = useState('');
  const [submode, setSubmode] = useState<
    'list' | 'add-agent' | 'add-person' | 'token'
  >('list');
  const [activeIndex, setActiveIndex] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSubmode('list');
      setActiveIndex(0);
      return;
    }
    const frame = globalThis.requestAnimationFrame(() => {
      searchRef.current?.focus();
    });
    return () => globalThis.cancelAnimationFrame(frame);
  }, [open]);

  const options = useMemo<PickerOption[]>(() => {
    const items: PickerOption[] = [
      {
        key: 'core:me',
        group: 'core',
        label: 'Me',
        subtitle: directory?.me?.email ?? 'Personal queue',
        selection: {
          assigneeKind: 'human',
          assigneeUserId: directory?.me?.userId ?? null,
          label: 'Me',
        },
        searchText: `me self personal ${directory?.me?.name ?? ''}`,
      },
      {
        key: 'core:jovie',
        group: 'core',
        label: 'Jovie',
        subtitle: 'Built-in agent',
        statusDot: 'connected',
        selection: {
          assigneeKind: 'jovie',
          label: 'Jovie',
          roleLabel: 'Built-in agent',
        },
        searchText: 'jovie built-in agent ai assistant autonomous',
      },
    ];

    for (const agent of directory?.agents ?? []) {
      const roleLabel = agent.roleLabel ?? formatCreatorAgentKind(agent.kind);
      items.push({
        key: `agent:${agent.id}`,
        group: 'agents',
        label: agent.name,
        subtitle: roleLabel,
        statusDot: agent.status,
        selection: {
          assigneeKind: 'agent',
          assigneeAgentId: agent.id,
          label: agent.name,
          roleLabel,
        },
        searchText: `${agent.name} ${roleLabel} ${agent.kind} agent`,
      });
    }

    for (const member of directory?.team ?? []) {
      items.push({
        key: `team:${member.userId}`,
        group: 'people',
        label: member.name,
        subtitle: member.role,
        selection: {
          assigneeKind: 'human',
          assigneeUserId: member.userId,
          label: member.name,
          roleLabel: member.role,
        },
        searchText: `${member.name} ${member.role} ${member.email ?? ''} team`,
      });
    }

    for (const contact of directory?.contacts ?? []) {
      items.push({
        key: `contact:${contact.id}`,
        group: 'people',
        label: contact.name,
        subtitle: contact.roleLabel,
        selection: {
          assigneeKind: 'contact',
          assigneeContactPersonId: contact.id,
          label: contact.name,
          roleLabel: contact.roleLabel,
        },
        searchText: `${contact.name} ${contact.roleLabel} ${contact.companyName ?? ''} ${contact.email ?? ''}`,
      });
    }

    return items;
  }, [directory]);

  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(opt => opt.searchText.toLowerCase().includes(needle));
  }, [options, query]);

  const selectOption = (opt: PickerOption) => {
    onSelect(opt.selection);
    onOpenChange(false);
  };

  const coreOptions = filteredOptions.filter(o => o.group === 'core');
  const agentOptions = filteredOptions.filter(o => o.group === 'agents');
  const peopleOptions = filteredOptions.filter(o => o.group === 'people');
  const flatFiltered = [...coreOptions, ...agentOptions, ...peopleOptions];

  const renderGroup = (
    heading: string,
    items: readonly PickerOption[],
    action?: ReactNode
  ) => {
    if (items.length === 0 && !action) return null;
    return (
      <div className='py-1'>
        <div className='flex items-center justify-between px-2.5 py-1'>
          <span className='text-3xs font-semibold uppercase tracking-wide text-tertiary-token'>
            {heading}
          </span>
          {action}
        </div>
        {items.map(opt => {
          const idx = flatFiltered.indexOf(opt);
          const selected = isSameSelection(value, opt.selection);
          return (
            <PlainButton
              key={opt.key}
              type='button'
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => selectOption(opt)}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors',
                idx === activeIndex
                  ? 'bg-surface-2 text-primary-token'
                  : 'text-secondary-token hover:bg-surface-2 hover:text-primary-token'
              )}
            >
              {opt.selection.assigneeKind === 'jovie' ? (
                <Sparkles className='h-3.5 w-3.5 shrink-0 text-accent-blue' />
              ) : opt.selection.assigneeKind === 'agent' ? (
                <Bot className='h-3.5 w-3.5 shrink-0 text-accent-teal' />
              ) : (
                <UserAvatar name={opt.label} size='xs' />
              )}
              <span className='min-w-0 flex-1'>
                <span className='block truncate font-medium text-primary-token'>
                  {opt.label}
                </span>
                {opt.subtitle ? (
                  <span className='block truncate text-3xs text-tertiary-token'>
                    {opt.subtitle}
                  </span>
                ) : null}
              </span>
              {opt.statusDot ? (
                <span
                  role='img'
                  aria-label={opt.statusDot}
                  className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    opt.statusDot === 'connected'
                      ? 'bg-accent-green'
                      : 'bg-surface-3'
                  )}
                />
              ) : null}
              {selected ? (
                <Check className='h-3.5 w-3.5 shrink-0 text-primary-token' />
              ) : null}
            </PlainButton>
          );
        })}
      </div>
    );
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align={align}
        sideOffset={8}
        className='w-72'
        data-testid='task-assignee-picker'
      >
        {submode === 'list' ? (
          <div>
            <div className='relative flex items-center border-b border-subtle pb-1.5'>
              <Search className='pointer-events-none absolute left-2 h-3.5 w-3.5 text-tertiary-token' />
              <input
                ref={searchRef}
                value={query}
                onChange={event => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={event => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setActiveIndex(i =>
                      flatFiltered.length === 0
                        ? 0
                        : (i + 1) % flatFiltered.length
                    );
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setActiveIndex(i =>
                      flatFiltered.length === 0
                        ? 0
                        : (i - 1 + flatFiltered.length) % flatFiltered.length
                    );
                  } else if (event.key === 'Enter') {
                    const hit = flatFiltered[activeIndex];
                    if (hit) {
                      event.preventDefault();
                      selectOption(hit);
                    }
                  }
                }}
                placeholder='Search people, roles, or agents…'
                aria-label='Search Assignees'
                className='h-7 border-0 bg-transparent pl-7 text-xs shadow-none focus-visible:ring-0'
              />
            </div>

            <div className='max-h-72 overflow-y-auto py-0.5'>
              {renderGroup('Delegate', coreOptions)}
              {renderGroup(
                'Your Agents',
                agentOptions,
                <PlainButton
                  type='button'
                  onClick={() => setSubmode('add-agent')}
                  className='inline-flex items-center gap-0.5 text-3xs font-medium text-secondary-token hover:text-primary-token'
                >
                  <Plus className='h-3 w-3' />
                  Connect Agent
                </PlainButton>
              )}
              {renderGroup(
                'Team & Collaborators',
                peopleOptions,
                <PlainButton
                  type='button'
                  onClick={() => setSubmode('add-person')}
                  className='inline-flex items-center gap-0.5 text-3xs font-medium text-secondary-token hover:text-primary-token'
                >
                  <UserPlus className='h-3 w-3' />
                  Add Person
                </PlainButton>
              )}
              {flatFiltered.length === 0 ? (
                <p className='px-2.5 py-3 text-center text-xs text-tertiary-token'>
                  No match. Add a person or connect an agent above.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <TaskAssigneeCreateModes
          submode={submode}
          setSubmode={setSubmode}
          onSelect={onSelect}
          onOpenChange={onOpenChange}
        />
      </PopoverContent>
    </Popover>
  );
}

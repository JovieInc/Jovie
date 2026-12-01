import type {
  CreatorAgentKind,
  TaskAssigneeDirectory,
  TaskAssigneeSelection,
  TaskView,
} from './types';

export interface FlowRouteSuggestion {
  readonly assignee: TaskAssigneeSelection;
  readonly label: string;
  readonly roleLabel: string | null;
  readonly reason: string;
}

export interface QuickCaptureResolution {
  readonly title: string;
  readonly assignee: TaskAssigneeSelection;
  readonly matchedMention: string | null;
}

const AGENT_KIND_LABELS: Record<CreatorAgentKind, string> = {
  claude_code: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  chatgpt: 'ChatGPT',
  grok: 'Grok',
  mcp: 'MCP Agent',
  webhook: 'Webhook Agent',
  custom: 'Custom Agent',
};

export function formatCreatorAgentKind(
  kind: CreatorAgentKind | null | undefined
): string {
  return kind ? AGENT_KIND_LABELS[kind] : 'Agent';
}

const ROLE_ROUTE_RULES: ReadonlyArray<{
  readonly titlePattern: RegExp;
  readonly rolePattern: RegExp;
  readonly reason: string;
}> = [
  {
    titlePattern:
      /\b(cover|artwork|thumbnail|poster|flyer|graphic|banner|logo|merch|design|visual|sleeve|vinyl art)\b/i,
    rolePattern: /\b(graphic|design|art|visual|creative|photo|illustrat)/i,
    reason: 'Design role',
  },
  {
    titlePattern:
      /\b(video|reel|tiktok|shorts|teaser|trailer|edit|cut|visualizer|footage|clip|lyric video|mv)\b/i,
    rolePattern: /\b(video|edit|film|director|motion|cinema)/i,
    reason: 'Video role',
  },
  {
    titlePattern:
      /\b(mix|master|stem|vocal|trackout|audio|bounce|instrumentals|prod)\b/i,
    rolePattern: /\b(mix|master|engineer|produc|audio)/i,
    reason: 'Audio role',
  },
  {
    titlePattern:
      /\b(tour|venue|booking|show|festival|gig|routing|advance|rider)\b/i,
    rolePattern: /\b(book|tour|live|agent|manager)/i,
    reason: 'Live & booking',
  },
  {
    titlePattern:
      /\b(brand|sponsor|sync|licensing|partnership|deal|invoice|contract)\b/i,
    rolePattern: /\b(brand|partner|sync|manager|business|legal)/i,
    reason: 'Business role',
  },
];

const JOVIE_COPY_PATTERN =
  /\b(press release|pitch|bio|caption|captions|newsletter|email|outreach|rollout|plan|research|draft|announce|copy|epk)\b/i;

const CODE_AGENT_PATTERN =
  /\b(code|script|api|automation|webhook|bug|deploy|website|landing page|scrape|sync script)\b/i;

const CODE_AGENT_KINDS = new Set<CreatorAgentKind>([
  'claude_code',
  'codex',
  'cursor',
  'mcp',
]);

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Matches an inline `@mention` (e.g. `@Maya`, `@designer`, `@Jovie`, `@Claude`)
 * against the profile's unified directory and removes the token from the title.
 */
export function resolveQuickCaptureInput(
  rawTitle: string,
  directory: TaskAssigneeDirectory | undefined,
  fallback: TaskAssigneeSelection
): QuickCaptureResolution {
  const trimmed = rawTitle.trim();
  const mentionMatch = /(?:^|\s)@([a-z0-9._-]{2,32})(?=\s|$)/i.exec(trimmed);
  if (!mentionMatch) {
    return { title: trimmed, assignee: fallback, matchedMention: null };
  }

  const rawToken = mentionMatch[1] ?? '';
  const needle = normalizeToken(rawToken);
  const matched = matchAssigneeByToken(needle, directory);
  if (!matched) {
    return { title: trimmed, assignee: fallback, matchedMention: null };
  }

  const stripped = trimmed
    .replace(mentionMatch[0], ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title: stripped || trimmed,
    assignee: matched,
    matchedMention: `@${rawToken}`,
  };
}

function matchAssigneeByToken(
  needle: string,
  directory: TaskAssigneeDirectory | undefined
): TaskAssigneeSelection | null {
  if (!needle) return null;
  if (needle === 'jovie') {
    return {
      assigneeKind: 'jovie',
      label: 'Jovie',
      roleLabel: 'Built-in agent',
    };
  }
  if (needle === 'me' || needle === 'self') {
    return {
      assigneeKind: 'human',
      assigneeUserId: directory?.me?.userId ?? null,
      label: 'Me',
    };
  }
  if (!directory) return null;

  for (const agent of directory.agents) {
    if (agent.status === 'disconnected') continue;
    const fields = [
      agent.name,
      agent.roleLabel ?? '',
      formatCreatorAgentKind(agent.kind),
    ];
    if (fields.some(f => normalizeToken(f).includes(needle))) {
      return {
        assigneeKind: 'agent',
        assigneeAgentId: agent.id,
        label: agent.name,
        roleLabel: agent.roleLabel ?? formatCreatorAgentKind(agent.kind),
      };
    }
  }

  for (const contact of directory.contacts) {
    const fields = [contact.name, contact.roleLabel, contact.companyName ?? ''];
    if (fields.some(f => normalizeToken(f).includes(needle))) {
      return {
        assigneeKind: 'contact',
        assigneeContactPersonId: contact.id,
        label: contact.name,
        roleLabel: contact.roleLabel,
      };
    }
  }

  for (const member of directory.team) {
    const fields = [member.name, member.role, member.email ?? ''];
    if (fields.some(f => normalizeToken(f).includes(needle))) {
      return {
        assigneeKind: 'human',
        assigneeUserId: member.userId,
        label: member.isSelf ? 'Me' : member.name,
        roleLabel: member.role,
      };
    }
  }

  return null;
}

/**
 * Deterministic, zero-latency flow routing suggestion while typing a task title.
 * Never overrides an explicit selection; surfaced as an optional `Tab` accept chip.
 */
export function suggestTaskAssignee(
  draftTitle: string,
  directory: TaskAssigneeDirectory | undefined
): FlowRouteSuggestion | null {
  const text = draftTitle.trim();
  if (text.length < 4) return null;

  if (directory) {
    for (const rule of ROLE_ROUTE_RULES) {
      if (!rule.titlePattern.test(text)) continue;

      const contact = directory.contacts.find(c =>
        rule.rolePattern.test(`${c.roleLabel} ${c.name}`)
      );
      if (contact) {
        return {
          assignee: {
            assigneeKind: 'contact',
            assigneeContactPersonId: contact.id,
            label: contact.name,
            roleLabel: contact.roleLabel,
          },
          label: contact.name,
          roleLabel: contact.roleLabel,
          reason: rule.reason,
        };
      }

      const agent = directory.agents.find(
        a =>
          a.status === 'connected' &&
          rule.rolePattern.test(`${a.roleLabel ?? ''} ${a.name}`)
      );
      if (agent) {
        return {
          assignee: {
            assigneeKind: 'agent',
            assigneeAgentId: agent.id,
            label: agent.name,
            roleLabel: agent.roleLabel ?? formatCreatorAgentKind(agent.kind),
          },
          label: agent.name,
          roleLabel: agent.roleLabel ?? formatCreatorAgentKind(agent.kind),
          reason: rule.reason,
        };
      }
    }

    if (CODE_AGENT_PATTERN.test(text)) {
      const codeAgent = directory.agents.find(
        a => a.status === 'connected' && CODE_AGENT_KINDS.has(a.kind)
      );
      if (codeAgent) {
        return {
          assignee: {
            assigneeKind: 'agent',
            assigneeAgentId: codeAgent.id,
            label: codeAgent.name,
            roleLabel:
              codeAgent.roleLabel ?? formatCreatorAgentKind(codeAgent.kind),
          },
          label: codeAgent.name,
          roleLabel:
            codeAgent.roleLabel ?? formatCreatorAgentKind(codeAgent.kind),
          reason: 'Connected agent',
        };
      }
    }
  }

  if (JOVIE_COPY_PATTERN.test(text)) {
    return {
      assignee: {
        assigneeKind: 'jovie',
        label: 'Jovie',
        roleLabel: 'Built-in agent',
      },
      label: 'Jovie',
      roleLabel: 'Built-in agent',
      reason: 'Jovie can draft this',
    };
  }

  return null;
}

export function buildTaskHandoffBrief(
  task: Pick<
    TaskView,
    | 'title'
    | 'description'
    | 'priority'
    | 'dueAt'
    | 'releaseTitle'
    | 'assigneeName'
    | 'assigneeRole'
  >
): string {
  const lines = [task.title];
  const meta: string[] = [];
  if (task.releaseTitle) meta.push(`Release: ${task.releaseTitle}`);
  if (task.priority !== 'none') meta.push(`Priority: ${task.priority}`);
  if (task.dueAt) {
    meta.push(`Due: ${task.dueAt.toISOString().slice(0, 10)}`);
  }
  if (meta.length > 0) lines.push(meta.join(' · '));
  if (task.description?.trim()) {
    lines.push('', task.description.trim());
  }
  return lines.join('\n');
}

export function buildCollaboratorMailtoHref(
  task: Pick<
    TaskView,
    | 'title'
    | 'description'
    | 'priority'
    | 'dueAt'
    | 'releaseTitle'
    | 'assigneeName'
    | 'assigneeRole'
  >,
  email: string
): string {
  const subject = encodeURIComponent(task.title);
  const body = encodeURIComponent(buildTaskHandoffBrief(task));
  return `mailto:${encodeURIComponent(email)}?subject=${subject}&body=${body}`;
}

export function buildJovieDelegationPrompt(
  task: Pick<TaskView, 'title' | 'description' | 'releaseTitle' | 'category'>
): string {
  const parts = [`Handle this task for me: "${task.title}".`];
  if (task.releaseTitle) parts.push(`Release: ${task.releaseTitle}.`);
  if (task.category) parts.push(`Category: ${task.category}.`);
  if (task.description?.trim()) {
    parts.push(`Context: ${task.description.trim()}`);
  }
  parts.push('Draft the complete deliverable so I can review and approve it.');
  return parts.join(' ');
}

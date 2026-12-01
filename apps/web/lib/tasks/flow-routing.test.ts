import { describe, expect, it } from 'vitest';
import {
  buildCollaboratorMailtoHref,
  buildJovieDelegationPrompt,
  buildTaskHandoffBrief,
  formatCreatorAgentKind,
  resolveQuickCaptureInput,
  suggestTaskAssignee,
} from './flow-routing';
import type { TaskAssigneeDirectory, TaskAssigneeSelection } from './types';

const directory: TaskAssigneeDirectory = {
  me: {
    userId: 'user-me',
    name: 'Tim',
    email: 'tim@jov.ie',
    role: 'owner',
    isSelf: true,
  },
  agents: [
    {
      id: 'agent-claude',
      name: 'Claude Code',
      kind: 'claude_code',
      roleLabel: 'Engineering & web builds',
      status: 'connected',
      webhookUrl: 'https://agent.example.com/claude',
      tokenPrefix: 'jva_12345678',
      lastSeenAt: new Date('2026-12-01T18:00:00.000Z'),
    },
    {
      id: 'agent-paused',
      name: 'Codex Nightly',
      kind: 'codex',
      roleLabel: 'Paused agent',
      status: 'paused',
      webhookUrl: null,
      tokenPrefix: 'jva_87654321',
      lastSeenAt: null,
    },
  ],
  team: [
    {
      userId: 'user-me',
      name: 'Tim',
      email: 'tim@jov.ie',
      role: 'owner',
      isSelf: true,
    },
    {
      userId: 'user-sam',
      name: 'Sam Rivera',
      email: 'sam@jov.ie',
      role: 'manager',
      isSelf: false,
    },
  ],
  contacts: [
    {
      id: 'contact-maya',
      name: 'Maya Lin',
      email: 'maya@studio.co',
      companyName: 'Studio Lin',
      roleLabel: 'Graphic Designer',
      phone: null,
    },
    {
      id: 'contact-devon',
      name: 'Devon Brooks',
      email: 'devon@cuts.tv',
      companyName: null,
      roleLabel: 'Video Editor',
      phone: null,
    },
    {
      id: 'contact-eli',
      name: 'Eli Vance',
      email: null,
      companyName: 'Soundhouse',
      roleLabel: 'Mix Engineer',
      phone: null,
    },
  ],
};

const defaultSelf: TaskAssigneeSelection = {
  assigneeKind: 'human',
  assigneeUserId: 'user-me',
  label: 'Me',
};

describe('flow-routing', () => {
  it('formats creator agent kinds into human-readable labels', () => {
    expect(formatCreatorAgentKind('claude_code')).toBe('Claude Code');
    expect(formatCreatorAgentKind('codex')).toBe('Codex');
    expect(formatCreatorAgentKind('mcp')).toBe('MCP Agent');
  });

  it('parses @jovie, @agent, @role, and @person mentions and strips them from titles', () => {
    expect(
      resolveQuickCaptureInput(
        'Draft Spotify pitch notes @jovie',
        directory,
        defaultSelf
      )
    ).toEqual({
      title: 'Draft Spotify pitch notes',
      assignee: {
        assigneeKind: 'jovie',
        label: 'Jovie',
        roleLabel: 'Built-in agent',
      },
      matchedMention: '@jovie',
    });

    expect(
      resolveQuickCaptureInput(
        '@designer Finalize deluxe cover art 3000x3000',
        directory,
        defaultSelf
      )
    ).toEqual({
      title: 'Finalize deluxe cover art 3000x3000',
      assignee: {
        assigneeKind: 'contact',
        assigneeContactPersonId: 'contact-maya',
        label: 'Maya Lin',
        roleLabel: 'Graphic Designer',
      },
      matchedMention: '@designer',
    });

    expect(
      resolveQuickCaptureInput(
        'Cut 30s tour teaser reel @devon',
        directory,
        defaultSelf
      )
    ).toEqual({
      title: 'Cut 30s tour teaser reel',
      assignee: {
        assigneeKind: 'contact',
        assigneeContactPersonId: 'contact-devon',
        label: 'Devon Brooks',
        roleLabel: 'Video Editor',
      },
      matchedMention: '@devon',
    });

    expect(
      resolveQuickCaptureInput(
        'Wire webhook handler @claude',
        directory,
        defaultSelf
      )
    ).toEqual({
      title: 'Wire webhook handler',
      assignee: {
        assigneeKind: 'agent',
        assigneeAgentId: 'agent-claude',
        label: 'Claude Code',
        roleLabel: 'Engineering & web builds',
      },
      matchedMention: '@claude',
    });

    expect(
      resolveQuickCaptureInput(
        'Approve tour budget @sam',
        directory,
        defaultSelf
      )
    ).toEqual({
      title: 'Approve tour budget',
      assignee: {
        assigneeKind: 'human',
        assigneeUserId: 'user-sam',
        label: 'Sam Rivera',
        roleLabel: 'manager',
      },
      matchedMention: '@sam',
    });
  });

  it('ignores unknown @handles and preserves explicit fallback selection', () => {
    const fallback: TaskAssigneeSelection = {
      assigneeKind: 'jovie',
      label: 'Jovie',
      roleLabel: 'Built-in agent',
    };
    expect(
      resolveQuickCaptureInput(
        'Follow up with @unknownhandle',
        directory,
        fallback
      )
    ).toEqual({
      title: 'Follow up with @unknownhandle',
      assignee: fallback,
      matchedMention: null,
    });
  });

  it('suggests the best specialist collaborator, connected agent, or Jovie deterministically', () => {
    expect(
      suggestTaskAssignee('Design single cover art for Friday drop', directory)
    ).toMatchObject({
      assignee: {
        assigneeKind: 'contact',
        assigneeContactPersonId: 'contact-maya',
      },
      label: 'Maya Lin',
      reason: 'Design role',
    });

    expect(
      suggestTaskAssignee('Edit 15s reels cut for tour announce', directory)
    ).toMatchObject({
      assignee: {
        assigneeKind: 'contact',
        assigneeContactPersonId: 'contact-devon',
      },
      label: 'Devon Brooks',
      reason: 'Video role',
    });

    expect(
      suggestTaskAssignee('Final master stem check for track 4', directory)
    ).toMatchObject({
      assignee: {
        assigneeKind: 'contact',
        assigneeContactPersonId: 'contact-eli',
      },
      label: 'Eli Vance',
      reason: 'Audio role',
    });

    expect(
      suggestTaskAssignee('Draft press bio and outreach email', directory)
    ).toMatchObject({
      assignee: { assigneeKind: 'jovie', label: 'Jovie' },
      reason: 'Jovie can draft this',
    });

    expect(
      suggestTaskAssignee('Fix website webhook bug on tour site', directory)
    ).toMatchObject({
      assignee: {
        assigneeKind: 'agent',
        assigneeAgentId: 'agent-claude',
      },
      reason: 'Connected agent',
    });

    expect(suggestTaskAssignee('hi', directory)).toBeNull();
  });

  it('builds collaborator handoff briefs, mailto links, and Jovie prompts', () => {
    const task = {
      title: 'Create 3000x3000 single artwork',
      description: 'Use the neon blue palette and include parental advisory.',
      priority: 'high' as const,
      dueAt: new Date('2026-12-10T00:00:00.000Z'),
      releaseTitle: 'Midnight Pulse',
      category: 'design',
      assigneeName: 'Maya Lin',
      assigneeRole: 'Graphic Designer',
    };

    const brief = buildTaskHandoffBrief(task);
    expect(brief).toContain('Create 3000x3000 single artwork');
    expect(brief).toContain('Release: Midnight Pulse');
    expect(brief).toContain('Priority: high');
    expect(brief).toContain('Due: 2026-12-10');
    expect(brief).toContain(
      'Use the neon blue palette and include parental advisory.'
    );

    const mailto = buildCollaboratorMailtoHref(task, 'maya@studio.co');
    expect(mailto).toContain('mailto:maya%40studio.co?');
    expect(mailto).toContain('subject=');
    expect(mailto).toContain('body=');

    const prompt = buildJovieDelegationPrompt(task);
    expect(prompt).toContain('Create 3000x3000 single artwork');
    expect(prompt).toContain('Midnight Pulse');
    expect(prompt).toContain('Category: design');
  });
});

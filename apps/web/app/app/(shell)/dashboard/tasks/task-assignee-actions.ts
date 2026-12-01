'use server';

import { and, asc, eq, isNull } from 'drizzle-orm';
import { after } from 'next/server';
import { z } from 'zod';
import { getCachedAuth } from '@/lib/auth/cached';
import { getDashboardContacts } from '@/lib/contacts/queries';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { users } from '@/lib/db/schema/auth';
import {
  creatorAgentKindEnum,
  creatorAgentStatusEnum,
} from '@/lib/db/schema/enums';
import {
  creatorContactAssignments,
  creatorContactPeople,
  creatorContactResponsibilities,
  userProfileClaims,
} from '@/lib/db/schema/profiles';
import { creatorAgents } from '@/lib/db/schema/tasks';
import { requireTasksWorkspaceAccess } from '@/lib/entitlements/tasks-gate';
import { isScreenCertAppShellFixtureProfile } from '@/lib/screen-cert/app-shell-fixture-gate';
import {
  dispatchAgentTaskWake,
  generateCreatorAgentToken,
  validateAgentWebhookUrl,
} from '@/lib/tasks/agent-token.server';
import { updateTaskInTransaction } from '@/lib/tasks/mutations.server';
import { readTask } from '@/lib/tasks/readers.server';
import { mapTaskRow } from '@/lib/tasks/task-view';
import type {
  CreatorAgentKind,
  CreatorAgentStatus,
  CreatorAgentSummary,
  TaskAssigneeDirectory,
  TaskCollaborator,
  TaskView,
} from '@/lib/tasks/types';
import { requireProfileId } from '../requireProfileId';

const createAgentSchema = z.object({
  name: z.string().trim().min(1, 'Agent name is required').max(80),
  kind: z.enum(creatorAgentKindEnum.enumValues).default('custom'),
  roleLabel: z.string().trim().max(80).optional().nullable(),
  webhookUrl: z.string().trim().max(500).optional().nullable(),
});

const updateAgentSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  roleLabel: z.string().trim().max(80).optional().nullable(),
  status: z.enum(creatorAgentStatusEnum.enumValues).optional(),
  webhookUrl: z.string().trim().max(500).optional().nullable(),
});

const createCollaboratorSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  roleLabel: z.string().trim().min(1, 'Role is required').max(80),
  email: z
    .string()
    .trim()
    .email('Enter a valid email')
    .max(255)
    .optional()
    .or(z.literal('')),
  companyName: z.string().trim().max(120).optional().or(z.literal('')),
});

const reviewAgentWorkSchema = z.object({
  taskId: z.uuid(),
  decision: z.enum(['approve', 'request_changes']),
  feedback: z.string().trim().max(2000).optional(),
  expectedMutationVersion: z.number().int().positive().optional(),
});

const CONTACT_ROLE_LABELS: Record<string, string> = {
  bookings: 'Booking Agent',
  management: 'Manager',
  press_pr: 'Press & PR',
  brand_partnerships: 'Brand Partnerships',
  music_collaboration: 'Music Collaborator',
  fan_general: 'General Contact',
  other: 'Collaborator',
};

function toAgentSummary(
  row: typeof creatorAgents.$inferSelect
): CreatorAgentSummary {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    roleLabel: row.roleLabel ?? null,
    webhookUrl: row.webhookUrl ?? null,
    tokenPrefix: row.tokenPrefix,
    status: row.status,
    lastSeenAt: row.lastSeenAt ?? null,
  };
}

async function requireAssigneeMutationScope() {
  await requireTasksWorkspaceAccess();
  const { userId } = await getCachedAuth({ session: 'fresh' });
  if (!userId) throw new Error('Authentication required');
  const profileId = await requireProfileId();
  return { actorId: userId, profileId };
}

export async function getTaskAssignees(): Promise<TaskAssigneeDirectory> {
  const profileId = await requireProfileId();
  if (isScreenCertAppShellFixtureProfile(profileId)) {
    return { me: null, agents: [], team: [], contacts: [] };
  }
  await requireTasksWorkspaceAccess();
  const { userId } = await getCachedAuth();

  const [agentRows, teamRows, contactRows] = await Promise.all([
    db
      .select()
      .from(creatorAgents)
      .where(eq(creatorAgents.creatorProfileId, profileId))
      .orderBy(asc(creatorAgents.createdAt)),
    db
      .select({
        userId: userProfileClaims.userId,
        role: userProfileClaims.role,
        name: users.name,
        email: users.email,
      })
      .from(userProfileClaims)
      .innerJoin(users, eq(users.id, userProfileClaims.userId))
      .where(
        and(
          eq(userProfileClaims.creatorProfileId, profileId),
          isNull(users.deletedAt),
          eq(users.userStatus, 'active')
        )
      )
      .orderBy(asc(userProfileClaims.createdAt)),
    getDashboardContacts(db, profileId),
  ]);

  const team = teamRows.map(row => ({
    userId: String(row.userId),
    name: row.name?.trim() || row.email?.split('@')[0] || 'Team Member',
    email: row.email ?? null,
    role: row.role,
    isSelf: Boolean(userId && String(row.userId) === String(userId)),
  }));

  const me = team.find(member => member.isSelf) ?? null;

  const contacts: TaskCollaborator[] = contactRows
    .filter(c => !c.isSystemDefault && Boolean(c.personName?.trim()))
    .map(c => ({
      id: c.id,
      name: c.personName!.trim(),
      roleLabel:
        c.customLabel?.trim() || CONTACT_ROLE_LABELS[c.role] || 'Collaborator',
      email: c.email ?? null,
      phone: c.phone ?? null,
      companyName: c.companyName ?? null,
    }));

  return {
    me,
    agents: agentRows.map(toAgentSummary),
    team: team.filter(member => !member.isSelf),
    contacts,
  };
}

export async function createCreatorAgent(input: {
  readonly name: string;
  readonly kind: CreatorAgentKind;
  readonly roleLabel?: string | null;
  readonly webhookUrl?: string | null;
}): Promise<{
  readonly agent: CreatorAgentSummary;
  readonly apiToken: string;
}> {
  const { actorId, profileId } = await requireAssigneeMutationScope();
  const parsed = createAgentSchema.parse(input);
  const webhookUrl = validateAgentWebhookUrl(parsed.webhookUrl);
  const { token, tokenHash, tokenPrefix } = generateCreatorAgentToken();

  const created = await runAtomicDbOperation(
    async tx => {
      const [row] = await tx
        .insert(creatorAgents)
        .values({
          creatorProfileId: profileId,
          name: parsed.name,
          kind: parsed.kind,
          roleLabel: parsed.roleLabel?.trim() || null,
          webhookUrl,
          tokenHash,
          tokenPrefix,
          status: 'connected',
        })
        .returning();
      if (!row) throw new Error('Failed to create agent');
      return row;
    },
    { actorId, retry: 'serialization' }
  );

  return {
    agent: toAgentSummary(created),
    apiToken: token,
  };
}

export async function updateCreatorAgent(
  agentId: string,
  input: {
    readonly name?: string;
    readonly roleLabel?: string | null;
    readonly status?: CreatorAgentStatus;
    readonly webhookUrl?: string | null;
  }
): Promise<CreatorAgentSummary> {
  const { actorId, profileId } = await requireAssigneeMutationScope();
  const parsed = updateAgentSchema.parse(input);
  const webhookUrl =
    parsed.webhookUrl !== undefined
      ? validateAgentWebhookUrl(parsed.webhookUrl)
      : undefined;

  const updated = await runAtomicDbOperation(
    async tx => {
      const [row] = await tx
        .update(creatorAgents)
        .set({
          ...(parsed.name !== undefined ? { name: parsed.name } : {}),
          ...(parsed.roleLabel !== undefined
            ? { roleLabel: parsed.roleLabel?.trim() || null }
            : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          ...(webhookUrl !== undefined ? { webhookUrl } : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(creatorAgents.id, agentId),
            eq(creatorAgents.creatorProfileId, profileId)
          )
        )
        .returning();
      if (!row) throw new Error('Agent not found');
      return row;
    },
    { actorId, retry: 'serialization' }
  );

  return toAgentSummary(updated);
}

export async function deleteCreatorAgent(
  agentId: string
): Promise<{ readonly success: true }> {
  const { actorId, profileId } = await requireAssigneeMutationScope();
  await runAtomicDbOperation(
    async tx => {
      const [deleted] = await tx
        .delete(creatorAgents)
        .where(
          and(
            eq(creatorAgents.id, agentId),
            eq(creatorAgents.creatorProfileId, profileId)
          )
        )
        .returning({ id: creatorAgents.id });
      if (!deleted) throw new Error('Agent not found');
    },
    { actorId, retry: 'serialization' }
  );
  return { success: true };
}

export async function createTaskCollaborator(input: {
  readonly name: string;
  readonly roleLabel: string;
  readonly email?: string;
  readonly companyName?: string;
}): Promise<TaskCollaborator> {
  const { actorId, profileId } = await requireAssigneeMutationScope();
  const parsed = createCollaboratorSchema.parse(input);
  const email = parsed.email?.trim() || null;
  const companyName = parsed.companyName?.trim() || null;

  return runAtomicDbOperation(
    async tx => {
      const [person] = await tx
        .insert(creatorContactPeople)
        .values({
          creatorProfileId: profileId,
          displayName: parsed.name,
          companyName,
          email,
          preferredChannel: email ? 'email' : null,
        })
        .returning();
      if (!person) throw new Error('Failed to create collaborator');

      await tx
        .insert(creatorContactResponsibilities)
        .values({
          creatorProfileId: profileId,
          role: 'other',
          customLabel: parsed.roleLabel,
        })
        .onConflictDoNothing();

      const [responsibility] = await tx
        .select({ id: creatorContactResponsibilities.id })
        .from(creatorContactResponsibilities)
        .where(
          and(
            eq(creatorContactResponsibilities.creatorProfileId, profileId),
            eq(creatorContactResponsibilities.role, 'other'),
            eq(creatorContactResponsibilities.customLabel, parsed.roleLabel)
          )
        )
        .limit(1);

      if (responsibility) {
        await tx.insert(creatorContactAssignments).values({
          personId: person.id,
          responsibilityId: responsibility.id,
          isActive: true,
          isPrimary: true,
          sortOrder: 0,
        });
      }

      return {
        id: person.id,
        name: parsed.name,
        roleLabel: parsed.roleLabel,
        email,
        phone: null,
        companyName,
      };
    },
    { actorId, retry: 'serialization' }
  );
}

export async function reviewTaskAgentWork(input: {
  readonly taskId: string;
  readonly decision: 'approve' | 'request_changes';
  readonly feedback?: string;
  readonly expectedMutationVersion?: number;
}): Promise<TaskView> {
  const { actorId, profileId } = await requireAssigneeMutationScope();
  const parsed = reviewAgentWorkSchema.parse(input);

  const updated = await runAtomicDbOperation(
    async tx => {
      const patch =
        parsed.decision === 'approve'
          ? {
              status: 'done' as const,
              agentStatus: 'approved' as const,
              agentError: null,
              expectedMutationVersion: parsed.expectedMutationVersion,
            }
          : {
              status: 'in_progress' as const,
              agentStatus: 'queued' as const,
              agentError: null,
              ...(parsed.feedback
                ? {
                    agentInput: {
                      feedback: parsed.feedback,
                      requestedAt: new Date().toISOString(),
                    },
                  }
                : {}),
              expectedMutationVersion: parsed.expectedMutationVersion,
            };

      const saved = await updateTaskInTransaction(
        tx,
        profileId,
        parsed.taskId,
        patch
      );
      return (await readTask(tx, profileId, saved.id)) ?? mapTaskRow(saved);
    },
    { actorId, retry: 'serialization' }
  );

  if (
    parsed.decision === 'request_changes' &&
    updated.assigneeKind === 'agent' &&
    updated.assigneeAgentId
  ) {
    const agentId = updated.assigneeAgentId;
    const wake = async () => {
      const [agent] = await db
        .select({
          id: creatorAgents.id,
          name: creatorAgents.name,
          webhookUrl: creatorAgents.webhookUrl,
          status: creatorAgents.status,
        })
        .from(creatorAgents)
        .where(
          and(
            eq(creatorAgents.id, agentId),
            eq(creatorAgents.creatorProfileId, profileId)
          )
        )
        .limit(1);
      if (agent) {
        await dispatchAgentTaskWake({
          agent,
          task: updated,
          event: 'task.changes_requested',
          feedback: parsed.feedback ?? null,
        });
      }
    };
    try {
      after(wake);
    } catch {
      void wake().catch(() => {});
    }
  }

  return updated;
}

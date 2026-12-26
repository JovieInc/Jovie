import { sql as drizzleSql, inArray, type SQL } from 'drizzle-orm';
import { chatConversations } from '@/lib/db/schema/chat';
import { tasks } from '@/lib/db/schema/tasks';
import { DEFAULT_RELEASE_TASK_TEMPLATE } from './default-template';

/** Template tasks that only make sense before the music is out. */
export const LAUNCH_ONLY_TEMPLATE_TITLES: readonly string[] =
  DEFAULT_RELEASE_TASK_TEMPLATE.filter(item => !item.usefulAfterRelease).map(
    item => item.title
  );

/**
 * Matches a stored launch-only task of music that is already out, which
 * nobody has started, finished, edited or handed to an agent. Plans made
 * before JOV-17991 hold these rows (pitches, press, cover, dates, uploads),
 * and they can never be done. Readers hide them; nothing is deleted.
 *
 * Launch-only comes from the same marks that shape new plans: the catalog
 * row's `useful_after_release` for catalog tasks, the template item's
 * `usefulAfterRelease` for template tasks. Released follows `isReleaseOut`.
 */
export function untouchedLaunchTaskOfReleasedMusic(): SQL {
  const catalogSlug = drizzleSql`(${tasks.metadata} ->> 'catalogSlug')`;
  const launchOnlyTemplateTask =
    LAUNCH_ONLY_TEMPLATE_TITLES.length > 0
      ? inArray(tasks.title, [...LAUNCH_ONLY_TEMPLATE_TITLES])
      : drizzleSql`false`;

  return drizzleSql`(
    ${tasks.releaseId} IS NOT NULL
    AND ${tasks.status} = 'todo'
    AND ${tasks.startedAt} IS NULL
    AND ${tasks.completedAt} IS NULL
    AND ${tasks.mutationVersion} <= 1
    AND ${tasks.agentStatus} = 'idle'
    AND EXISTS (
      SELECT 1 FROM discog_releases AS released_release
      WHERE released_release.id = ${tasks.releaseId}
        AND (
          released_release.release_date <= now()
          OR (
            released_release.release_date IS NULL
            AND released_release.status = 'released'
          )
        )
    )
    AND CASE
      WHEN ${catalogSlug} IS NOT NULL THEN NOT EXISTS (
        SELECT 1 FROM release_task_catalog AS useful_catalog_task
        WHERE useful_catalog_task.slug = ${catalogSlug}
          AND useful_catalog_task.useful_after_release
      )
      ELSE ${launchOnlyTemplateTask}
    END
  )`;
}

/** Every task list and count reads through this filter. */
export function visibleTaskCondition(): SQL {
  // Chat reserves a task id for every conversation. A missing source must
  // still pass the filter, including rows with NULL metadata.
  const untouchedChat = drizzleSql`(
    (${tasks.metadata} ->> 'source') IS NOT DISTINCT FROM 'chat_conversation'
    AND ${tasks.status} = 'todo'
    AND ${tasks.agentStatus} = 'idle'
    AND ${tasks.startedAt} IS NULL
    AND ${tasks.completedAt} IS NULL
    AND ${tasks.mutationVersion} <= 1
  )`;
  // Older welcome chats also left searchable work records for interviews.
  return drizzleSql`NOT ${untouchedChat} AND NOT ${untouchedLaunchTaskOfReleasedMusic()} AND NOT EXISTS (
    SELECT 1 FROM ${chatConversations}
    WHERE ${chatConversations.id} = ${tasks.conversationId}
      AND ${chatConversations.sessionId} IS NOT NULL
  )`;
}

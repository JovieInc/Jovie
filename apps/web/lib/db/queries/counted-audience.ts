import { sql as drizzleSql } from 'drizzle-orm';
import { audienceMembers as member } from '@/lib/db/schema/analytics';

// The stored projection of classifyVisitor. Filter before grouping or paging.
// Older members retain neither raw IP nor UA. A burst alone warrants caution,
// never exclusion. Ignore city entirely.
export function countedAudience() {
  return drizzleSql<boolean>`not (coalesce(${member.tags}, '[]'::jsonb) @> '["bot"]'::jsonb)`;
}
function unsureAudience() {
  return drizzleSql<boolean>`(coalesce(${member.tags}, '[]'::jsonb) @> '["unsure"]'::jsonb or
  (${member.type}='anonymous' and ${member.visits}>=3
  and ${member.lastSeenAt} - ${member.firstSeenAt} <= interval '1 minute'
  and coalesce(${member.latestActions}, '[]'::jsonb)='[]'::jsonb))`;
}
export function audienceIntent() {
  return drizzleSql<
    typeof member.$inferSelect.intentLevel
  >`case when ${unsureAudience()} and ${member.intentLevel}='high' then 'medium' else ${member.intentLevel} end`;
}
export function audienceTags() {
  return drizzleSql<
    string[]
  >`case when ${unsureAudience()} and not(coalesce(${member.tags}, '[]'::jsonb) @> '["unsure"]'::jsonb) then coalesce(${member.tags}, '[]'::jsonb) || '["unsure"]'::jsonb else ${member.tags} end`;
}

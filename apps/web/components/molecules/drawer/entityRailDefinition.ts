import type { CommonDropdownItem } from '@jovie/ui';
import type { ReactNode } from 'react';
import { SIDEBAR_WIDTH } from '@/lib/constants/layout';
import type { EntityRailActivityItem } from './EntityRailActivityFeed';

export const RAIL_WIDTH = SIDEBAR_WIDTH;
export type EntityRailEntityType =
  | 'release'
  | 'work'
  | 'audio'
  | 'video'
  | 'photo'
  | 'document'
  | 'social'
  | 'merch'
  | 'take'
  | 'add-release'
  | 'artist'
  | 'analytics'
  | 'add-connection'
  | 'photo-sync'
  | 'calendar-event'
  | 'show'
  | 'connected-profile'
  | 'service-match'
  | 'chat-release'
  | 'feedback'
  | 'creator'
  | 'admin-user'
  | 'review'
  | 'shipping'
  | 'certification-decision'
  | 'outbound'
  | 'track'
  | 'contact'
  | 'fan'
  | 'visitor'
  | 'artist-profile'
  | 'link'
  | 'tour-date'
  | 'task'
  | 'dsp-match'
  | 'pull-request'
  | 'agent'
  | 'certification'
  | 'cost-line';
export interface RailIdentity {
  title: string;
  picture?: ReactNode;
  who?: string;
  facts?: string;
}
export interface RailKeyValue {
  label: string;
  value: string | number | null | undefined;
}
export type RailPrimary =
  | {
      kind: 'link';
      url: string;
      visibility: string;
      changeVisibility?: (value: 'Public' | 'Private') => Promise<void>;
    }
  | { kind: 'value'; value: string }
  | { kind: 'item'; title: string; url: string }
  | { kind: 'item'; title: string; onOpen: () => void };
type Option = { value: string; label: string };
export type RailEditor =
  | { kind: 'text' | 'date'; save: (value: string | null) => Promise<void> }
  | {
      kind: 'choice';
      options: readonly Option[];
      save: (value: string) => Promise<void>;
    }
  | { kind: 'switch'; save: (value: boolean) => Promise<void> }
  | {
      kind: 'chips';
      options: readonly Option[];
      save: (value: string[]) => Promise<void>;
    };
export interface EntityRailProperty {
  label: string;
  value: string | number | boolean | string[] | null | undefined;
  editor?: RailEditor;
  copyValue?: string;
}
export interface RailRow {
  label: string;
  url: string;
  provider?: string;
}
export type RailSection = { label?: string } & (
  | { kind: 'properties'; items: readonly EntityRailProperty[] }
  | { kind: 'rows' | 'media'; items: readonly RailRow[] }
  | {
      kind: 'media';
      audio: {
        isPlaying: boolean;
        currentTime: number;
        duration: number;
        onToggle: () => void;
        onSeek: (seconds: number) => void;
      };
    }
  | { kind: 'media'; entries: readonly { label: string; open: () => void }[] }
  | { kind: 'rows'; counts: readonly { label: string; value: number }[] }
  | { kind: 'text'; text: string }
  | {
      kind: 'activity' | 'comments';
      items: readonly EntityRailActivityItem[];
      loadMore?: () => void;
    }
  | { kind: 'custom'; content: ReactNode }
  | { kind: 'text'; label: string; retry: () => void }
  | { kind: 'text'; copyLink: string }
);
export interface EntityRailTab {
  id: string;
  label: string;
  sections: readonly RailSection[];
}
type KeyValues = readonly [RailKeyValue?, RailKeyValue?, RailKeyValue?];
type Tabs = readonly [
  EntityRailTab,
  EntityRailTab?,
  EntityRailTab?,
  EntityRailTab?,
];
export interface EntityRailEntityConfig {
  identity: RailIdentity;
  keyValues?: KeyValues;
  primary?: RailPrimary;
  tabs?: Tabs;
  actions?: CommonDropdownItem[];
  nextStep?: string;
  opensAs?: 'rail' | 'page';
}
export function defineEntityRail<T>() {
  return <Result extends EntityRailEntityConfig>(
    definition: (
      item: T
    ) => Result &
      Record<Exclude<keyof Result, keyof EntityRailEntityConfig>, never>
  ): ((item: T) => EntityRailEntityConfig) => definition;
}
type Base = Pick<
  EntityRailEntityConfig,
  'identity' | 'keyValues' | 'primary' | 'actions' | 'nextStep'
>;
type ReleaseInput = Base & {
  details: RailSection[];
  providers: RailRow[];
  files?: RailSection[];
  documents?: RailSection[];
};
type FanInput = Base & {
  activity: RailSection[];
  details: RailSection[];
  sources: RailSection[];
};
function tab(label: string, sections: RailSection[]): EntityRailTab {
  return { id: label.toLowerCase(), label, sections };
}
const release = defineEntityRail<ReleaseInput>()(
  ({ details, providers, files, documents, ...base }) => ({
    ...base,
    tabs: [
      tab('Details', details),
      tab('Providers', [{ kind: 'rows', items: providers }]),
      tab('Files', files ?? []),
      tab('Documents', documents ?? []),
    ],
  })
);
const fan = defineEntityRail<FanInput>()(
  ({ activity, details, sources, ...base }) => ({
    ...base,
    tabs: [
      tab('Activity', activity),
      tab('Details', details),
      tab('Sources', sources),
    ],
  })
);
const standard = defineEntityRail<EntityRailEntityConfig>()(data => data);
export const ENTITY_RAIL_ENTITY_TABLE = {
  release,
  work: release,
  fan,
  visitor: fan,
  audio: standard,
  video: standard,
  photo: standard,
  document: standard,
  social: standard,
  merch: standard,
  take: standard,
  'add-release': standard,
  artist: standard,
  analytics: standard,
  'add-connection': standard,
  'photo-sync': standard,
  'calendar-event': standard,
  show: standard,
  'connected-profile': standard,
  'service-match': standard,
  'chat-release': standard,
  feedback: standard,
  creator: standard,
  'admin-user': standard,
  review: standard,
  shipping: standard,
  'certification-decision': standard,
  outbound: standard,
  track: standard,
  contact: standard,
  'artist-profile': defineEntityRail<EntityRailEntityConfig>()(data => data),
  link: standard,
  'tour-date': standard,
  task: standard,
  'dsp-match': standard,
  'pull-request': standard,
  agent: standard,
  certification: standard,
  'cost-line': standard,
} satisfies Record<
  EntityRailEntityType,
  (data: never) => EntityRailEntityConfig
>;

export function findAction(
  actions: CommonDropdownItem[] | undefined,
  id: string | undefined
): CommonDropdownItem | undefined {
  if (!id) return;
  for (const action of actions ?? []) {
    if (action.id === id) return action;
    if (action.type === 'submenu' || action.type === 'action-row') {
      const found = findAction(action.items, id);
      if (found) return action.disabled ? undefined : found;
    }
  }
}

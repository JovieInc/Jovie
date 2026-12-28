export const DEFAULT_RELEASE_ZONE = 'America/New_York';

const zones = new Set([
  ...Intl.supportedValuesOf('timeZone'),
  'UTC',
  'Etc/UTC',
]);
const formatters = new Map<string, Intl.DateTimeFormat>();

export function releaseZone(value: unknown): string {
  return typeof value === 'string' && zones.has(value)
    ? value
    : DEFAULT_RELEASE_ZONE;
}

export function releaseInstant(date: Date | string, zone?: string): Date {
  const day = new Date(date);
  if (!Number.isFinite(day.getTime())) return day;
  day.setUTCHours(0, 0, 0, 0);
  const timeZone = releaseZone(zone);
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longOffset',
    });
    formatters.set(timeZone, formatter);
  }
  const offsetAt = (ms: number) => {
    const name = formatter
      .formatToParts(ms)
      .find(p => p.type === 'timeZoneName')?.value;
    if (!name || name === 'GMT') return 0;
    const [hours, minutes] = name.slice(4).split(':').map(Number);
    return (name[3] === '-' ? -1 : 1) * (hours * 60 + minutes) * 60_000;
  };
  const utc = day.getTime();
  const candidate = utc - offsetAt(utc);
  return new Date(utc - offsetAt(candidate));
}

export interface ReleaseCalendar {
  readonly songCountdown?: boolean;
  readonly releaseTimeZone?: string;
  readonly revealDate?: string | null;
  readonly releaseDate: string | null;
}

export function releaseCalendar(
  release: Partial<ReleaseCalendar>
): ReleaseCalendar {
  return {
    releaseDate: release.releaseDate ?? null,
    revealDate: release.revealDate ?? null,
    songCountdown: release.songCountdown,
    releaseTimeZone: release.releaseTimeZone,
  };
}

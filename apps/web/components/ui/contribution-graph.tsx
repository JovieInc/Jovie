import type { CSSProperties } from 'react';
import type { ContributionData } from '@/components/ui/contribution-graph.types';
import { cn } from '@/lib/utils';

export type { ContributionData } from '@/components/ui/contribution-graph.types';

export interface ContributionGraphProps {
  readonly data?: readonly ContributionData[];
  readonly year?: number;
  readonly className?: string;
  readonly showLegend?: boolean;
  readonly showTooltips?: boolean;
  readonly ariaLabel?: string;
  readonly reducedMotion?: boolean;
}

interface CalendarCell extends Omit<ContributionData, 'count'> {
  readonly count: number | undefined;
  readonly inYear: boolean;
  readonly dayIndex: number;
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const WEEK_COUNT = 53;
const DAY_COUNT = 7;
const LEVELS = [0, 1, 2, 3, 4] as const;
const FALLBACK_GRAPH_YEAR = 2026;

function dateKeyFromDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = (date.getUTCMonth() + 1).toString().padStart(2, '0');
  const day = date.getUTCDate().toString().padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function getLevelClassName(level: number, inYear: boolean): string {
  if (!inYear) return 'bg-surface-1/30';
  if (level >= 4) return 'bg-accent';
  if (level === 3) return 'bg-accent/75';
  if (level === 2) return 'bg-accent/50';
  if (level === 1) return 'bg-accent/25';
  return 'bg-surface-2';
}

function isWorkday(dayIndex: number): boolean {
  return dayIndex >= 1 && dayIndex <= 5;
}

function formatDateLabel(dateKey: string): string {
  if (!dateKey) return '';

  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${dateKey}T00:00:00.000Z`));
}

function getContributionText(
  count: number | undefined,
  label?: string
): string {
  if (count === undefined) return 'Not measured';
  if (count === 0) return 'No rhythm signal';
  if (label) return label;
  if (count === 1) return '1 active Friday';
  return `${count} active Fridays`;
}

function getActiveCellStyle(day: CalendarCell): CSSProperties | undefined {
  if (day.count === undefined || day.count === 0 || !day.accentColor) {
    return undefined;
  }

  const filter = day.accentMuted
    ? 'saturate(0.72) brightness(0.9)'
    : 'saturate(0.86) brightness(0.96)';

  return {
    backgroundColor: day.accentColor,
    filter,
  };
}

function getCellOpacity({
  inYear,
  isActive,
  isFriday,
  isMuted,
}: Readonly<{
  inYear: boolean;
  isActive: boolean;
  isFriday: boolean;
  isMuted?: boolean;
}>): number {
  if (!inYear) return 0.08;
  if (isActive) return isMuted ? 0.9 : 1;
  return isFriday ? 0.18 : 0.12;
}

function getGraphYear(data: readonly ContributionData[]): number {
  const firstDate = data[0]?.date;
  const parsedYear = firstDate ? Number.parseInt(firstDate.slice(0, 4), 10) : 0;

  return Number.isFinite(parsedYear) && parsedYear > 0
    ? parsedYear
    : FALLBACK_GRAPH_YEAR;
}

export function ContributionGraph({
  data = [],
  year = getGraphYear(data),
  className,
  showLegend = true,
  showTooltips = true,
  ariaLabel,
  reducedMotion = false,
}: ContributionGraphProps) {
  const dataByDate = new Map(data.map(day => [day.date, day]));
  const { cells, monthLabels } = getCalendarCells(dataByDate, year);

  return (
    <div className={cn('w-full text-secondary-token', className)}>
      <div
        className='overflow-hidden pb-3'
        aria-label={ariaLabel ?? `Contribution graph for ${year}`}
        role='img'
      >
        <div
          aria-hidden='true'
          className='grid min-w-0 gap-1 text-3xs leading-none sm:gap-1'
          style={{
            gridTemplateColumns: `clamp(1.5rem, 3vw, 2rem) repeat(${WEEK_COUNT}, minmax(0, 1fr))`,
            gridTemplateRows: '1rem repeat(7, minmax(0, 1fr))',
          }}
        >
          {monthLabels.map(month => (
            <span
              key={month.id}
              className={cn(
                'self-end text-left text-3xs font-normal leading-none text-tertiary-token',
                month.monthIndex % 3 !== 0 && 'hidden sm:block'
              )}
              style={{ gridColumnStart: month.columnStart, gridRowStart: 1 }}
            >
              {month.label}
            </span>
          ))}

          {DAYS.map((day, dayIndex) => (
            <span
              key={day}
              className={cn(
                'self-center text-left text-3xs font-normal leading-none text-tertiary-token',
                !isWorkday(dayIndex) && 'opacity-0',
                day === 'Fri' && 'text-tertiary-token'
              )}
              style={{ gridColumnStart: 1, gridRowStart: dayIndex + 2 }}
            >
              {day}
            </span>
          ))}

          {cells.map((day, index) => {
            const weekIndex = Math.floor(index / DAY_COUNT);
            const isFriday = day.dayIndex === 5;
            const isActive = day.count !== undefined && day.count > 0;
            const isWeekend = !isWorkday(day.dayIndex);
            const activeCellStyle = getActiveCellStyle(day);
            const opacity = getCellOpacity({
              inYear: day.inYear,
              isActive,
              isFriday,
              isMuted: day.accentMuted,
            });

            return (
              <div
                key={day.date}
                className={cn('aspect-square', isWeekend && 'opacity-[0.12]')}
                style={{
                  gridColumnStart: weekIndex + 2,
                  gridRowStart: day.dayIndex + 2,
                }}
                title={
                  showTooltips
                    ? `${formatDateLabel(day.date)}: ${getContributionText(
                        day.count,
                        day.label
                      )}`
                    : undefined
                }
              >
                <div
                  className={cn(
                    'h-full w-full rounded-xs',
                    getLevelClassName(day.level, day.inYear),
                    isFriday && !isActive && day.inYear && 'bg-surface-2/80'
                  )}
                  style={{
                    ...activeCellStyle,
                    opacity,
                    transform: `scale(${isActive ? 1.02 : 0.86})`,
                    transition: reducedMotion
                      ? undefined
                      : 'opacity 280ms ease-out, transform 280ms ease-out',
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>

      {showLegend ? (
        <div className='mt-4 flex items-center justify-end gap-2 text-2xs text-tertiary-token'>
          <span>Less</span>
          <div className='flex items-center gap-1'>
            {LEVELS.map(level => (
              <span
                key={level}
                className={cn(
                  'h-3 w-3 rounded-xs',
                  getLevelClassName(level, true)
                )}
              />
            ))}
          </div>
          <span>More</span>
        </div>
      ) : null}
    </div>
  );
}

export default ContributionGraph;

function getCalendarCells(
  dataByDate: ReadonlyMap<string, ContributionData>,
  year: number
): {
  readonly cells: readonly CalendarCell[];
  readonly monthLabels: readonly {
    readonly id: string;
    readonly label: string;
    readonly columnStart: number;
    readonly monthIndex: number;
  }[];
} {
  const startDate = new Date(Date.UTC(year, 0, 1));
  const firstSunday = new Date(startDate);
  firstSunday.setUTCDate(startDate.getUTCDate() - startDate.getUTCDay());

  const cells: CalendarCell[] = [];
  const monthLabels: {
    readonly id: string;
    readonly label: string;
    readonly columnStart: number;
    readonly monthIndex: number;
  }[] = [];
  const seenMonths = new Set<string>();

  for (let weekIndex = 0; weekIndex < WEEK_COUNT; weekIndex += 1) {
    const weekDate = new Date(firstSunday);
    weekDate.setUTCDate(firstSunday.getUTCDate() + weekIndex * DAY_COUNT);

    if (weekDate.getUTCFullYear() === year) {
      const monthKey = `${year}-${weekDate.getUTCMonth()}`;

      if (!seenMonths.has(monthKey)) {
        seenMonths.add(monthKey);
        monthLabels.push({
          id: monthKey,
          label: MONTHS[weekDate.getUTCMonth()] ?? '',
          columnStart: weekIndex + 2,
          monthIndex: weekDate.getUTCMonth(),
        });
      }
    }

    for (let dayIndex = 0; dayIndex < DAY_COUNT; dayIndex += 1) {
      const currentDate = new Date(firstSunday);
      currentDate.setUTCDate(
        firstSunday.getUTCDate() + weekIndex * DAY_COUNT + dayIndex
      );

      const date = dateKeyFromDate(currentDate);
      const inYear = currentDate.getUTCFullYear() === year;
      const contribution = dataByDate.get(date);

      cells.push({
        date,
        count: contribution?.count,
        level: contribution?.level ?? 0,
        accentColor: contribution?.accentColor,
        accentMuted: contribution?.accentMuted,
        label: contribution?.label,
        inYear,
        dayIndex,
      });
    }
  }

  return { cells, monthLabels };
}

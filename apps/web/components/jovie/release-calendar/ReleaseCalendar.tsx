'use client';

// @coverage-via apps/web/components/jovie/release-calendar/ReleaseCalendar.test.tsx

import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ContentSurfaceCard } from '@/components/molecules/ContentSurfaceCard';
import { RELEASE_PLAN_MOVE_REMIX_NEAR_LA } from '@/lib/release-planning/demo-events';
import {
  addDaysIso,
  DEMO_PLAN_START_FRIDAY,
  DEMO_TOUR_DATES,
  type DemoMoment,
  fridayOfWeek,
  moveRemixNearLAShow,
} from '@/lib/release-planning/demo-plan';
import {
  MOMENT_COLOR,
  MOMENT_LABEL,
} from '@/lib/release-planning/moment-display';

const MOVED_BADGE_DURATION_MS = 1500;

export interface ReleaseCalendarProps {
  readonly plan: DemoMoment[];
  readonly onPlanChange: (next: DemoMoment[]) => void;
  readonly onMomentClick: (moment: DemoMoment) => void;
}

interface WeekColumn {
  readonly friday: string;
  readonly weekStart: string;
  readonly weekEnd: string;
  readonly moments: DemoMoment[];
  readonly tourDates: typeof DEMO_TOUR_DATES;
}

function buildWeeks(plan: DemoMoment[]): WeekColumn[] {
  const tourFridays = DEMO_TOUR_DATES.map(t => fridayOfWeek(t.date));
  const planFridays = plan.map(m => m.friday);
  const allFridays = [
    DEMO_PLAN_START_FRIDAY,
    ...planFridays,
    ...tourFridays,
  ].sort((a, b) => a.localeCompare(b));
  const start = allFridays[0] ?? DEMO_PLAN_START_FRIDAY;
  const end = allFridays.at(-1) ?? DEMO_PLAN_START_FRIDAY;
  const buffer = addDaysIso(end, 7);

  const fridays: string[] = [];
  let cursor = start;
  while (cursor <= buffer) {
    fridays.push(cursor);
    cursor = addDaysIso(cursor, 7);
  }

  return fridays.map(friday => {
    const weekStart = addDaysIso(friday, -4); // Monday
    const weekEnd = addDaysIso(friday, 2); // Sunday
    const moments = plan.filter(m => m.friday === friday);
    const tourDates = DEMO_TOUR_DATES.filter(
      t => fridayOfWeek(t.date) === friday
    );
    return { friday, weekStart, weekEnd, moments, tourDates };
  });
}

const MONTH_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function formatShort(iso: string): string {
  return MONTH_FORMATTER.format(new Date(`${iso}T00:00:00Z`));
}

export function ReleaseCalendar({
  plan,
  onPlanChange,
  onMomentClick,
}: ReleaseCalendarProps) {
  const weeks = useMemo(() => buildWeeks(plan), [plan]);
  const [movedSlug, setMovedSlug] = useState<string | null>(null);
  const [hasOverflow, setHasOverflow] = useState(false);
  const calendarRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const weekRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const movedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isEmpty = plan.length === 0;
  const needsScrollTabStop = isEmpty && hasOverflow;

  useEffect(() => {
    const calendar = calendarRef.current;
    const track = trackRef.current;
    if (!isEmpty || !calendar || !track) return;

    const measure = () =>
      setHasOverflow(calendar.scrollWidth > calendar.clientWidth);
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(calendar);
    observer.observe(track);
    return () => observer.disconnect();
  }, [isEmpty]);

  useEffect(() => {
    const handle = () => {
      const next = moveRemixNearLAShow(plan);
      const prevRemix = plan.find(m => m.momentType === 'remix');
      const nextRemix = next.find(m => m.momentType === 'remix');
      onPlanChange(next);
      if (!nextRemix) return;
      if (prevRemix?.friday === nextRemix.friday) return;
      setMovedSlug(nextRemix.slug);
      requestAnimationFrame(() => {
        const el = weekRefs.current.get(nextRemix.friday);
        el?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'center',
        });
      });
      if (movedTimerRef.current !== null) {
        globalThis.clearTimeout(movedTimerRef.current);
      }
      movedTimerRef.current = globalThis.setTimeout(() => {
        setMovedSlug(null);
        movedTimerRef.current = null;
      }, MOVED_BADGE_DURATION_MS);
    };
    globalThis.addEventListener(RELEASE_PLAN_MOVE_REMIX_NEAR_LA, handle);
    return () => {
      globalThis.removeEventListener(RELEASE_PLAN_MOVE_REMIX_NEAR_LA, handle);
      if (movedTimerRef.current !== null) {
        globalThis.clearTimeout(movedTimerRef.current);
        movedTimerRef.current = null;
      }
    };
  }, [plan, onPlanChange]);

  return (
    <ContentSurfaceCard
      ref={calendarRef}
      surface='table'
      data-testid='release-calendar'
      role={needsScrollTabStop ? 'region' : undefined}
      aria-label={needsScrollTabStop ? 'Release calendar' : undefined}
      tabIndex={needsScrollTabStop ? 0 : undefined}
      className='overflow-x-auto'
    >
      <LayoutGroup>
        <div ref={trackRef} className='flex min-w-max gap-3 p-4'>
          {weeks.map(week => (
            <div
              key={week.friday}
              ref={node => {
                if (node) weekRefs.current.set(week.friday, node);
                else weekRefs.current.delete(week.friday);
              }}
              data-testid={`release-calendar-week-${week.friday}`}
              className='flex w-44 shrink-0 flex-col gap-2'
            >
              <div className='flex items-baseline justify-between border-b border-(--linear-border-subtle) pb-1'>
                <span className='text-xs font-semibold tracking-wide text-(--linear-text-secondary)'>
                  {formatShort(week.friday)}
                </span>
                <span className='text-3xs text-(--linear-text-tertiary)'>
                  Fri
                </span>
              </div>
              <div className='flex min-h-24 flex-col gap-2'>
                {week.tourDates.map(tour => (
                  <div
                    key={tour.id}
                    data-testid={`release-tour-date-${tour.id}`}
                    className='rounded border border-dashed border-(--color-border-default) px-2 py-1 text-2xs text-secondary-token'
                  >
                    <span className='font-semibold'>Tour</span> · {tour.city}
                    <div className='text-3xs text-tertiary-token'>
                      {formatShort(tour.date)}
                    </div>
                  </div>
                ))}
                <AnimatePresence initial={false}>
                  {week.moments.map(moment => (
                    <motion.button
                      key={moment.slug}
                      type='button'
                      layoutId={`moment-${moment.slug}`}
                      data-testid={`release-moment-card-${moment.slug}`}
                      data-release-date={moment.friday}
                      data-moment-type={moment.momentType}
                      onClick={() => onMomentClick(moment)}
                      className={`relative flex flex-col gap-1 rounded-md border px-2 py-2 text-left text-xs transition-colors ${MOMENT_COLOR[moment.momentType]}`}
                      transition={{
                        layout: { duration: 0.5, ease: 'easeInOut' },
                      }}
                    >
                      <span className='text-3xs font-semibold tracking-wide opacity-80'>
                        {MOMENT_LABEL[moment.momentType]}
                      </span>
                      <span className='font-medium leading-snug'>
                        {moment.title}
                      </span>
                      {movedSlug === moment.slug && (
                        <motion.span
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          data-testid={`release-calendar-moved-badge-${moment.slug}`}
                          className='absolute -right-1 -top-2 rounded-full bg-surface-2 px-2 py-0.5 text-3xs font-semibold text-secondary-token shadow-sm'
                        >
                          Moved
                        </motion.span>
                      )}
                    </motion.button>
                  ))}
                </AnimatePresence>
              </div>
            </div>
          ))}
        </div>
      </LayoutGroup>
    </ContentSurfaceCard>
  );
}

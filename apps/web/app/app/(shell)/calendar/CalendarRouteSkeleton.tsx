import { PageContent } from '@/components/organisms/PageShell';
import { PageToolbar } from '@/components/organisms/table';
import { WorkspacePage } from '@/components/organisms/WorkspacePage';
import month from './month.module.css';

const CALENDAR_WEEKDAY_KEYS = [
  'weekday-sun',
  'weekday-mon',
  'weekday-tue',
  'weekday-wed',
  'weekday-thu',
  'weekday-fri',
  'weekday-sat',
] as const;

const CALENDAR_GRID_CELL_KEYS = [
  'calendar-cell-01',
  'calendar-cell-02',
  'calendar-cell-03',
  'calendar-cell-04',
  'calendar-cell-05',
  'calendar-cell-06',
  'calendar-cell-07',
  'calendar-cell-08',
  'calendar-cell-09',
  'calendar-cell-10',
  'calendar-cell-11',
  'calendar-cell-12',
  'calendar-cell-13',
  'calendar-cell-14',
  'calendar-cell-15',
  'calendar-cell-16',
  'calendar-cell-17',
  'calendar-cell-18',
  'calendar-cell-19',
  'calendar-cell-20',
  'calendar-cell-21',
  'calendar-cell-22',
  'calendar-cell-23',
  'calendar-cell-24',
  'calendar-cell-25',
  'calendar-cell-26',
  'calendar-cell-27',
  'calendar-cell-28',
  'calendar-cell-29',
  'calendar-cell-30',
  'calendar-cell-31',
  'calendar-cell-32',
  'calendar-cell-33',
  'calendar-cell-34',
  'calendar-cell-35',
  'calendar-cell-36',
  'calendar-cell-37',
  'calendar-cell-38',
  'calendar-cell-39',
  'calendar-cell-40',
  'calendar-cell-41',
  'calendar-cell-42',
] as const;

export function CalendarRouteSkeleton() {
  return (
    <WorkspacePage
      aria-busy='true'
      aria-label='Loading Calendar'
      aria-live='polite'
      frame='none'
      contentPadding='none'
      toolbar={
        <PageToolbar
          start={<div className='skeleton h-7 w-56 rounded-full' />}
          end={<div className='skeleton h-7 w-12 rounded-full' />}
        />
      }
    >
      <PageContent className='px-3 py-2 sm:px-3 sm:py-2'>
        <div className='flex h-full min-h-0 flex-col gap-3'>
          <div
            data-testid='calendar-grid-skeleton'
            className='min-w-0 overflow-hidden'
          >
            <div className='system-b-calendar-month-grid gap-1'>
              {CALENDAR_WEEKDAY_KEYS.map(key => (
                <div key={key} className='px-2 py-2'>
                  <div className='skeleton mx-auto h-3 w-8 rounded-sm' />
                </div>
              ))}
            </div>
            <div className='system-b-calendar-month-grid gap-1'>
              {CALENDAR_GRID_CELL_KEYS.map(key => (
                <div
                  key={key}
                  className={`system-b-calendar-day-cell p-2 ${month.day}`}
                >
                  <div className='skeleton mb-2 h-3 w-5 rounded-sm' />
                  <div className='skeleton h-4 w-full rounded-sm' />
                </div>
              ))}
            </div>
          </div>
        </div>
      </PageContent>
    </WorkspacePage>
  );
}

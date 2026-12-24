import Link from 'next/link';
import type {
  AboutContactRow,
  AboutDetail,
  AboutFactAction,
  AboutLead,
  AboutRoleContent,
} from '@/lib/profile/person-facts/about';

const EYEBROW_CLASS_NAME = 'mb-2 text-2xs font-book text-on-media/50';
const PILL_LINK_CLASS_NAME =
  'group flex h-11 shrink-0 touch-manipulation items-center focus-visible:outline-none';
const PILL_FACE_CLASS_NAME =
  'profile-glass-pill profile-glass-pill--flat flex h-8 items-center justify-center px-3.5 text-app font-medium leading-none transition-colors duration-subtle group-hover:bg-interactive-hover group-focus-visible:ring-2 group-focus-visible:ring-focus';

function FactAction({
  action,
  testId,
}: {
  readonly action: AboutFactAction;
  readonly testId?: string;
}) {
  const face = <span className={PILL_FACE_CLASS_NAME}>{action.label}</span>;
  if (action.external) {
    return (
      <a
        href={action.href}
        target='_blank'
        rel='noopener noreferrer'
        className={PILL_LINK_CLASS_NAME}
        data-testid={testId}
      >
        {face}
      </a>
    );
  }
  return (
    <Link
      href={action.href}
      prefetch={false}
      className={PILL_LINK_CLASS_NAME}
      data-testid={testId}
    >
      {face}
    </Link>
  );
}

function LeadBlock({
  lead,
  contactHref,
}: {
  readonly lead: AboutLead;
  readonly contactHref: string | null;
}) {
  if (lead.shape === 'number') {
    return (
      <section data-testid='profile-about-lead' data-shape='number'>
        <h2 className={EYEBROW_CLASS_NAME}>{lead.eyebrow}</h2>
        <p className='text-2xl font-medium tabular-nums text-on-media break-words'>
          {lead.value}
        </p>
      </section>
    );
  }

  if (lead.shape === 'list') {
    return (
      <section data-testid='profile-about-lead' data-shape='list'>
        <h2 className={EYEBROW_CLASS_NAME}>{lead.eyebrow}</h2>
        <ul className='flex flex-col'>
          {lead.rows.map(row => (
            <li
              key={`${row.title}:${row.subtitle ?? ''}`}
              className='flex min-h-11 items-center justify-between gap-4'
            >
              <div className='min-w-0'>
                <p className='text-sm text-on-media break-words'>{row.title}</p>
                {row.subtitle ? (
                  <p className='text-xs text-on-media/50 break-words'>
                    {row.subtitle}
                  </p>
                ) : null}
              </div>
              {contactHref ? (
                <FactAction
                  action={{
                    label: lead.contactActionLabel,
                    href: contactHref,
                    external: false,
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section data-testid='profile-about-lead' data-shape='title'>
      <h2 className={EYEBROW_CLASS_NAME}>{lead.eyebrow}</h2>
      {lead.title ? (
        <p className='text-xl font-medium text-on-media text-balance break-words'>
          {lead.title}
        </p>
      ) : null}
      {lead.subtitle ? (
        <p className='mt-1 text-xs text-on-media/50 break-words'>
          {lead.subtitle}
        </p>
      ) : null}
      {lead.stats && lead.stats.length > 0 ? (
        <dl className='mt-3 flex flex-wrap gap-x-10 gap-y-3'>
          {lead.stats.map(stat => (
            <div key={stat.label} className='flex flex-col-reverse'>
              <dt className='text-2xs text-on-media/50'>{stat.label}</dt>
              <dd className='text-xl tabular-nums text-on-media'>
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {lead.action ? (
        <div className='mt-1'>
          <FactAction action={lead.action} testId='profile-about-lead-action' />
        </div>
      ) : null}
      {lead.chips && lead.chips.length > 0 ? (
        <div className='mt-2 flex flex-wrap items-center gap-2'>
          {lead.chipsLabel ? (
            <span className='text-2xs text-on-media/50'>{lead.chipsLabel}</span>
          ) : null}
          {lead.chips.map(chip => (
            <span
              key={chip}
              className='rounded-full border border-(--profile-status-pill-border) bg-(--profile-status-pill-bg) px-3 py-1 text-2xs font-caption text-(--profile-status-pill-fg)'
            >
              {chip}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function DetailsBlock({
  details,
}: {
  readonly details: readonly AboutDetail[];
}) {
  return (
    <section data-testid='profile-about-details'>
      <h2 className={EYEBROW_CLASS_NAME}>Details</h2>
      <dl className='flex flex-col gap-3'>
        {details.map(detail => (
          <div key={detail.key} className='flex gap-4 text-sm'>
            <dt className='w-28 shrink-0 text-on-media/50'>{detail.label}</dt>
            <dd className='min-w-0 flex-1 text-on-media/80 break-words'>
              {detail.href ? (
                <a
                  href={detail.href}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='underline-offset-4 hover:underline'
                >
                  {detail.value}
                </a>
              ) : (
                detail.value
              )}
              {detail.secondary ? (
                <span className='text-on-media/50'>, {detail.secondary}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ContactRows({
  rows,
  contactHref,
}: {
  readonly rows: readonly AboutContactRow[];
  readonly contactHref: string | null;
}) {
  return (
    <ul className='flex flex-col' data-testid='profile-about-role-contacts'>
      {rows.map(row => (
        <li
          key={row.key}
          className='flex min-h-11 items-center justify-between gap-4'
        >
          <div className='min-w-0'>
            <p className='text-sm text-on-media'>{row.title}</p>
            <p className='text-xs text-on-media/50 break-words'>
              {row.subtitle}
            </p>
          </div>
          {contactHref ? (
            <FactAction
              action={{ label: 'Contact', href: contactHref, external: false }}
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * Role-specific About blocks in the shared order: Lead, Details, Contact.
 * Every value here already came through `getPublicPersonFacts`; a block with
 * no data is left out, title included.
 */
export function AboutRoleSections({
  content,
  contactHref,
}: {
  readonly content: AboutRoleContent;
  readonly contactHref: string | null;
}) {
  return (
    <>
      {content.lead ? (
        <LeadBlock lead={content.lead} contactHref={contactHref} />
      ) : null}
      {content.details.length > 0 ? (
        <DetailsBlock details={content.details} />
      ) : null}
      {content.contacts.length > 0 ? (
        <ContactRows rows={content.contacts} contactHref={contactHref} />
      ) : null}
    </>
  );
}

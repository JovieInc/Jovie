import Link from 'next/link';
import { MarketingContainer, MarketingHero } from '@/components/marketing';
import { VALUES_COPY } from '@/data/valuesCopy';

const ROW_CLASS =
  'grid gap-2 border-t border-subtle py-10 md:grid-cols-12 md:gap-8';
const LABEL_CLASS = 'text-base font-medium text-primary-token md:col-span-5';
const DETAIL_CLASS =
  'text-base leading-relaxed text-tertiary-token md:col-span-7 md:pt-0.5';

export function ValuesPageContent() {
  return (
    <>
      <MarketingHero
        variant='left'
        testId='marketing-section-hero'
        sectionVariant='left-none'
        sectionOwner='apps/web/components/organisms/ValuesPageContent.tsx'
      >
        <p className='text-sm font-medium text-tertiary-token'>
          {VALUES_COPY.eyebrow}
        </p>
        <h1 className='mt-6 max-w-3xl text-4xl font-semibold tracking-tight text-balance text-primary-token sm:text-5xl'>
          {VALUES_COPY.headline}
        </h1>
        <p className='mt-6 max-w-2xl text-base leading-relaxed text-secondary-token'>
          {VALUES_COPY.intro}
        </p>
      </MarketingHero>

      <MarketingContainer width='page' className='pb-24'>
        <section
          data-testid='marketing-section-content-prose'
          data-marketing-variant='article-body'
          data-marketing-owner='apps/web/components/organisms/ValuesPageContent.tsx'
        >
          {VALUES_COPY.items.map(item => (
            <div key={item.id} className={ROW_CLASS}>
              <h2 className={LABEL_CLASS}>{item.title}</h2>
              <p className={DETAIL_CLASS}>{item.detail}</p>
            </div>
          ))}
          <div className={ROW_CLASS}>
            <h2 className={LABEL_CLASS}>{VALUES_COPY.related.label}</h2>
            <ul
              className={`${DETAIL_CLASS} flex flex-wrap gap-x-8 gap-y-2 text-base text-secondary-token`}
            >
              {VALUES_COPY.related.links.map(link => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    prefetch={false}
                    className='text-primary-token underline underline-offset-4'
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </MarketingContainer>
    </>
  );
}

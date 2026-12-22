/**
 * Eval corpus for scripts/invariants/marketing-duplication.mjs (JOV-17659).
 * good/* are shared-section and content-as-data patterns the lint must allow;
 * bad/* are copied sections and copied copy it must catch. The lint runs this
 * corpus before every check, and marketing-duplication.contract.test.mjs runs it in CI.
 * Add a case whenever the detector misses a copy or flags a shared section.
 */
export const cases = [
  {
    id: 'good/shared-section-fed-by-data',
    note: 'Two pages render one shared section with their own copy as props.',
    expect: {
      sections: false,
      copy: false,
    },
    files: {
      'apps/web/components/marketing/FeatureSection.tsx':
        "import { Container } from '@/components/site/Container';\nimport { ArrowRight } from 'lucide-react';\nimport Link from 'next/link';\n\nexport interface FeatureSectionProps {\n  readonly id: string;\n  readonly eyebrow: string;\n  readonly title: string;\n  readonly body: string;\n  readonly items: readonly { id: string; title: string; body: string }[];\n  readonly href: string;\n  readonly cta: string;\n}\n\nexport function FeatureSection({ id, eyebrow, title, body, items, href, cta }: FeatureSectionProps) {\n  return (\n    <section className='relative overflow-hidden py-24 sm:py-32' aria-labelledby={id}>\n      <Container>\n        <div className='mx-auto max-w-2xl text-center'>\n          <p className='text-sm font-semibold text-accent'>{eyebrow}</p>\n          <h2 id={id} className='mt-2 text-4xl font-semibold tracking-tight'>{title}</h2>\n          <p className='mt-6 text-lg leading-8 text-secondary'>{body}</p>\n        </div>\n        <ul className='mx-auto mt-16 grid max-w-5xl gap-8 sm:grid-cols-3'>\n          {items.map(item => (\n            <li key={item.id} className='rounded-2xl border border-subtle p-6'>\n              <h3 className='text-base font-semibold'>{item.title}</h3>\n              <p className='mt-2 text-sm text-secondary'>{item.body}</p>\n            </li>\n          ))}\n        </ul>\n        <div className='mt-12 flex justify-center'>\n          <Link href={href} className='inline-flex items-center gap-2'>\n            {cta} <ArrowRight className='size-4' aria-hidden />\n          </Link>\n        </div>\n      </Container>\n    </section>\n  );\n}\n",
      'apps/web/app/(marketing)/smart-links/page.tsx':
        "import { FeatureSection } from '@/components/marketing/FeatureSection';\nimport { LINK_FEATURES } from '@/data/marketing/link_features';\n\nexport default function Page() {\n  return (\n    <FeatureSection\n      id='links-heading'\n      eyebrow='Smart links'\n      title='One link for every release you put out'\n      body='Send fans to the right store automatically, wherever they listen.'\n      items={LINK_FEATURES}\n      href='/smart-links'\n      cta='Start with smart links'\n    />\n  );\n}\n",
      'apps/web/app/(marketing)/instant-merch/page.tsx':
        "import { FeatureSection } from '@/components/marketing/FeatureSection';\nimport { MERCH_FEATURES } from '@/data/marketing/merch_features';\n\nexport default function Page() {\n  return (\n    <FeatureSection\n      id='merch-heading'\n      eyebrow='Instant merch'\n      title='Sell merch the moment your song drops'\n      body='Designs, storefront and fulfilment handled for you from day one.'\n      items={MERCH_FEATURES}\n      href='/instant-merch'\n      cta='Open your merch store'\n    />\n  );\n}\n",
    },
  },
  {
    id: 'good/content-as-data-rows',
    note: 'Two FAQ data modules share a row shape; repeated rows are data, not copied sections.',
    expect: {
      sections: false,
      copy: false,
    },
    files: {
      'apps/web/components/homepage/faq/linksFaq.ts':
        "export const LINKS_FAQ = [\n  { id: 'links_faq-0', question: 'Do smart links cost extra?', answer: 'They are included in every plan.' },\n  { id: 'links_faq-1', question: 'Can I use my own domain?', answer: 'Yes, connect any domain you own.' },\n  { id: 'links_faq-2', question: 'Do links update automatically?', answer: 'New stores appear as soon as they go live.' },\n  { id: 'links_faq-3', question: 'Can fans pre-save?', answer: 'Pre-save opens before release day.' },\n  { id: 'links_faq-4', question: 'Is there analytics?', answer: 'Every click is counted by source.' },\n] as const;\n",
      'apps/web/components/homepage/faq/merchFaq.ts':
        "export const MERCH_FAQ = [\n  { id: 'merch_faq-0', question: 'Who prints the shirts?', answer: 'Our print partner ships worldwide.' },\n  { id: 'merch_faq-1', question: 'When do I get paid?', answer: 'Payouts go out every two weeks.' },\n  { id: 'merch_faq-2', question: 'Can I upload designs?', answer: 'Upload art or let Jovie make one.' },\n  { id: 'merch_faq-3', question: 'What sizes are offered?', answer: 'Small through triple extra large.' },\n  { id: 'merch_faq-4', question: 'Are returns handled?', answer: 'Our partner handles every return.' },\n] as const;\n",
    },
  },
  {
    id: 'good/distinct-sections',
    note: 'Two heroes with different structure and different headlines.',
    expect: {
      sections: false,
      copy: false,
    },
    files: {
      'apps/web/components/marketing/SplitHero.tsx':
        "export function SplitHero() {\n  return (\n    <header className='grid gap-10 lg:grid-cols-2'>\n      <h1 className='text-5xl font-semibold'>Release music without the busywork</h1>\n      <img src='/hero.png' alt='' className='rounded-3xl' />\n    </header>\n  );\n}\n",
      'apps/web/components/marketing/BadgeHero.tsx':
        "import { Badge } from '@/components/ui/Badge';\n\nexport function BadgeHero({ onStart }: { onStart: () => void }) {\n  return (\n    <div className='flex flex-col items-start gap-4'>\n      <Badge tone='accent'>New</Badge>\n      <h1 className='text-6xl tracking-tight'>Every fan, every store, one profile</h1>\n      <button type='button' onClick={onStart}>Get started</button>\n    </div>\n  );\n}\n",
    },
  },
  {
    id: 'good/shared-class-strings',
    note: 'Identical long className strings are styling, not duplicated copy.',
    expect: {
      sections: false,
      copy: false,
    },
    files: {
      'apps/web/components/marketing/CardA.tsx':
        "export const CardA = () => <div className='rounded-2xl border border-subtle bg-surface-1 p-6 shadow-sm'>A</div>;\n",
      'apps/web/components/marketing/CardB.tsx':
        "export const CardB = () => <span className='rounded-2xl border border-subtle bg-surface-1 p-6 shadow-sm'>B</span>;\n",
    },
  },
  {
    id: 'bad/copied-section-verbatim',
    note: 'A section pasted into a second file unchanged.',
    expect: {
      sections: true,
      copy: true,
    },
    files: {
      'apps/web/app/(marketing)/smart-links/LinksSection.tsx':
        "import { Container } from '@/components/site/Container';\nimport { ArrowRight } from 'lucide-react';\nimport Link from 'next/link';\n\nexport function LinksSection() {\n  return (\n    <section className='relative overflow-hidden py-24 sm:py-32' aria-labelledby='links-heading'>\n      <Container>\n        <div className='mx-auto max-w-2xl text-center'>\n          <p className='text-sm font-semibold text-accent'>Smart links</p>\n          <h2 id='links-heading' className='mt-2 text-4xl font-semibold tracking-tight'>\n            One link for every release you put out\n          </h2>\n          <p className='mt-6 text-lg leading-8 text-secondary'>Send fans to the right store automatically, wherever they listen.</p>\n        </div>\n        <ul className='mx-auto mt-16 grid max-w-5xl gap-8 sm:grid-cols-3'>\n          {LINK_FEATURES.map(item => (\n            <li key={item.id} className='rounded-2xl border border-subtle p-6'>\n              <h3 className='text-base font-semibold'>{item.title}</h3>\n              <p className='mt-2 text-sm text-secondary'>{item.body}</p>\n            </li>\n          ))}\n        </ul>\n        <div className='mt-12 flex justify-center'>\n          <Link href='/smart-links' className='inline-flex items-center gap-2'>\n            Start with smart links <ArrowRight className='size-4' aria-hidden />\n          </Link>\n        </div>\n      </Container>\n    </section>\n  );\n}\n",
      'apps/web/components/homepage/LinksSection.tsx':
        "import { Container } from '@/components/site/Container';\nimport { ArrowRight } from 'lucide-react';\nimport Link from 'next/link';\n\nexport function LinksSection() {\n  return (\n    <section className='relative overflow-hidden py-24 sm:py-32' aria-labelledby='links-heading'>\n      <Container>\n        <div className='mx-auto max-w-2xl text-center'>\n          <p className='text-sm font-semibold text-accent'>Smart links</p>\n          <h2 id='links-heading' className='mt-2 text-4xl font-semibold tracking-tight'>\n            One link for every release you put out\n          </h2>\n          <p className='mt-6 text-lg leading-8 text-secondary'>Send fans to the right store automatically, wherever they listen.</p>\n        </div>\n        <ul className='mx-auto mt-16 grid max-w-5xl gap-8 sm:grid-cols-3'>\n          {LINK_FEATURES.map(item => (\n            <li key={item.id} className='rounded-2xl border border-subtle p-6'>\n              <h3 className='text-base font-semibold'>{item.title}</h3>\n              <p className='mt-2 text-sm text-secondary'>{item.body}</p>\n            </li>\n          ))}\n        </ul>\n        <div className='mt-12 flex justify-center'>\n          <Link href='/smart-links' className='inline-flex items-center gap-2'>\n            Start with smart links <ArrowRight className='size-4' aria-hidden />\n          </Link>\n        </div>\n      </Container>\n    </section>\n  );\n}\n",
    },
  },
  {
    id: 'bad/copied-section-reworded',
    note: 'The same section copied with renamed component and rewritten copy (Type-2 clone).',
    expect: {
      sections: true,
      copy: false,
    },
    files: {
      'apps/web/app/(marketing)/smart-links/LinksSection.tsx':
        "import { Container } from '@/components/site/Container';\nimport { ArrowRight } from 'lucide-react';\nimport Link from 'next/link';\n\nexport function LinksSection() {\n  return (\n    <section className='relative overflow-hidden py-24 sm:py-32' aria-labelledby='links-heading'>\n      <Container>\n        <div className='mx-auto max-w-2xl text-center'>\n          <p className='text-sm font-semibold text-accent'>Smart links</p>\n          <h2 id='links-heading' className='mt-2 text-4xl font-semibold tracking-tight'>\n            One link for every release you put out\n          </h2>\n          <p className='mt-6 text-lg leading-8 text-secondary'>Send fans to the right store automatically, wherever they listen.</p>\n        </div>\n        <ul className='mx-auto mt-16 grid max-w-5xl gap-8 sm:grid-cols-3'>\n          {LINK_FEATURES.map(item => (\n            <li key={item.id} className='rounded-2xl border border-subtle p-6'>\n              <h3 className='text-base font-semibold'>{item.title}</h3>\n              <p className='mt-2 text-sm text-secondary'>{item.body}</p>\n            </li>\n          ))}\n        </ul>\n        <div className='mt-12 flex justify-center'>\n          <Link href='/smart-links' className='inline-flex items-center gap-2'>\n            Start with smart links <ArrowRight className='size-4' aria-hidden />\n          </Link>\n        </div>\n      </Container>\n    </section>\n  );\n}\n",
      'apps/web/app/(marketing)/instant-merch/MerchSection.tsx':
        "import { Container } from '@/components/site/Container';\nimport { ArrowRight } from 'lucide-react';\nimport Link from 'next/link';\n\nexport function MerchSection() {\n  return (\n    <section className='relative overflow-hidden py-24 sm:py-32' aria-labelledby='merch-heading'>\n      <Container>\n        <div className='mx-auto max-w-2xl text-center'>\n          <p className='text-sm font-semibold text-accent'>Instant merch</p>\n          <h2 id='merch-heading' className='mt-2 text-4xl font-semibold tracking-tight'>\n            Sell merch the moment your song drops\n          </h2>\n          <p className='mt-6 text-lg leading-8 text-secondary'>Designs, storefront and fulfilment handled for you from day one.</p>\n        </div>\n        <ul className='mx-auto mt-16 grid max-w-5xl gap-8 sm:grid-cols-3'>\n          {MERCH_FEATURES.map(item => (\n            <li key={item.id} className='rounded-2xl border border-subtle p-6'>\n              <h3 className='text-base font-semibold'>{item.title}</h3>\n              <p className='mt-2 text-sm text-secondary'>{item.body}</p>\n            </li>\n          ))}\n        </ul>\n        <div className='mt-12 flex justify-center'>\n          <Link href='/instant-merch' className='inline-flex items-center gap-2'>\n            Open your merch store <ArrowRight className='size-4' aria-hidden />\n          </Link>\n        </div>\n      </Container>\n    </section>\n  );\n}\n",
    },
  },
  {
    id: 'bad/copied-copy-sentence',
    note: 'Different components restate one sentence of copy (case and punctuation differ).',
    expect: {
      sections: false,
      copy: true,
    },
    files: {
      'apps/web/components/marketing/SplitHero.tsx':
        "export function SplitHero() {\n  return (\n    <header className='grid gap-10 lg:grid-cols-2'>\n      <h1 className='text-5xl font-semibold'>Release music without the busywork.</h1>\n      <img src='/hero.png' alt='' className='rounded-3xl' />\n    </header>\n  );\n}\n",
      'apps/web/components/homepage/BadgeHero.tsx':
        "import { Badge } from '@/components/ui/Badge';\n\nexport function BadgeHero({ onStart }: { onStart: () => void }) {\n  return (\n    <div className='flex flex-col items-start gap-4'>\n      <Badge tone='accent'>New</Badge>\n      <h1 className='text-6xl tracking-tight'>Release Music Without The Busywork</h1>\n      <button type='button' onClick={onStart}>Get started</button>\n    </div>\n  );\n}\n",
    },
  },
];

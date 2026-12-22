// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/marketing-duplication.baseline.json","semantic":"combine-safe"}
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildBaseline,
  compareToBaseline,
  DUPLICATION_BASELINE_SCHEMA,
  DUPLICATION_MIN_TOKENS,
  DUPLICATION_ROOTS,
  type DuplicationBaseline,
  findDuplication,
  listDuplicationFiles,
  scanMarketingDuplication,
} from '@/tests/unit/marketing/marketing-duplication';

const repoRoot = path.resolve(__dirname, '../../../..');
const baselinePath = path.resolve(
  __dirname,
  '../../tests/unit/marketing/marketing-duplication.baseline.json'
);

function readBaseline(): DuplicationBaseline {
  return JSON.parse(readFileSync(baselinePath, 'utf8')) as DuplicationBaseline;
}

const featureSection = (names: {
  readonly component: string;
  readonly copy: string;
  readonly eyebrow: string;
  readonly className: string;
}) => `
import { ${names.copy} } from '@/data/marketing/copy';

export function ${names.component}() {
  return (
    <section className='${names.className}' aria-labelledby='${names.eyebrow}-heading'>
      <div className='mx-auto max-w-5xl px-6'>
        <p className='text-xs uppercase'>{${names.copy}.eyebrow}</p>
        <h2 id='${names.eyebrow}-heading' className='text-3xl'>
          {${names.copy}.headline}
        </h2>
        <p className='mt-4 text-base'>{${names.copy}.body}</p>
        <ul className='mt-8 grid gap-4 md:grid-cols-3'>
          {${names.copy}.items.map(item => (
            <li key={item.id} className='rounded-xl p-6'>
              <h3 className='text-lg'>{item.title}</h3>
              <p className='mt-2 text-sm'>{item.body}</p>
              {item.href ? (
                <a href={item.href} className='mt-4 inline-flex'>
                  {item.cta}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
`;

const metadataBlock = (copy: string, route: string) => `
export const metadata = {
  title: documentTitle(${copy}.metadataTitle),
  description: ${copy}.metadataDescription,
  keywords: [...${copy}.keywords],
  alternates: { canonical: \`\${BASE_URL}/${route}\` },
  openGraph: {
    title: ${copy}.metadataTitle,
    description: ${copy}.openGraphDescription,
    url: \`\${BASE_URL}/${route}\`,
    type: 'website',
    images: [ogCardFor('${route}')],
  },
  twitter: {
    card: 'summary_large_image',
    images: [ogCardFor('${route}').url],
  },
};
`;

describe('marketing duplication eval: known-bad cases are flagged', () => {
  it('flags a section copied verbatim into a second file', () => {
    const source = featureSection({
      component: 'FeatureSection',
      copy: 'FEATURE_COPY',
      eyebrow: 'feature',
      className: 'py-24',
    });
    const report = findDuplication([
      { file: 'a/PricingFeatures.tsx', source },
      { file: 'b/ProductFeatures.tsx', source },
    ]);
    expect(Object.keys(report.files)).toEqual([
      'a/PricingFeatures.tsx',
      'b/ProductFeatures.tsx',
    ]);
    expect(report.groups).toHaveLength(1);
    expect(report.groups[0]?.ranges.map(range => range.file)).toEqual([
      'a/PricingFeatures.tsx',
      'b/ProductFeatures.tsx',
    ]);
  });

  it('flags a copied section whose identifiers, copy and classes were rewritten', () => {
    const report = findDuplication([
      {
        file: 'a/ArtistBenefits.tsx',
        source: featureSection({
          component: 'ArtistBenefits',
          copy: 'ARTIST_COPY',
          eyebrow: 'benefits',
          className: 'py-24 bg-black',
        }),
      },
      {
        file: 'b/LabelBenefits.tsx',
        source: featureSection({
          component: 'LabelBenefitsGrid',
          copy: 'LABEL_BENEFITS_COPY',
          eyebrow: 'label',
          className: 'py-16',
        }),
      },
    ]);
    expect(report.files['a/ArtistBenefits.tsx']?.partners).toEqual([
      'b/LabelBenefits.tsx',
    ]);
    expect(
      report.files['b/LabelBenefits.tsx']?.duplicatedTokens
    ).toBeGreaterThan(DUPLICATION_MIN_TOKENS);
  });

  it('flags a per-route metadata block hand-copied between pages', () => {
    const report = findDuplication([
      { file: 'about/page.tsx', source: metadataBlock('ABOUT_COPY', 'about') },
      {
        file: 'values/page.tsx',
        source: metadataBlock('VALUES_COPY', 'values'),
      },
    ]);
    expect(Object.keys(report.files)).toEqual([
      'about/page.tsx',
      'values/page.tsx',
    ]);
  });

  it('the ratchet fails a new duplicated file and a file whose duplication grew', () => {
    const source = featureSection({
      component: 'FeatureSection',
      copy: 'FEATURE_COPY',
      eyebrow: 'feature',
      className: 'py-24',
    });
    const report = findDuplication([
      { file: 'a.tsx', source },
      { file: 'b.tsx', source },
    ]);
    const tokens = report.files['a.tsx']?.duplicatedTokens ?? 0;
    const known: DuplicationBaseline = {
      ...buildBaseline(report, 'JOV-17662'),
      files: { 'a.tsx': { duplicatedTokens: tokens - 1, partners: ['b.tsx'] } },
    };
    const { violations, tightened } = compareToBaseline(report, known);
    expect(tightened).toBeNull();
    expect(violations).toHaveLength(2);
    expect(violations[0]).toContain('a.tsx: duplicated tokens grew');
    expect(violations[1]).toContain('b.tsx:');
    expect(violations[1]).toContain('new duplication');
  });
});

describe('marketing duplication eval: known-good cases pass', () => {
  it('passes two pages that reuse one shared section with different props', () => {
    const page = (name: string, copy: string) => `
import { MarketingHero } from '~/sections';
import { MarketingFeatureGrid } from '~/sections';
import { ${copy} } from '@/data/marketing/copy';

export default function ${name}() {
  return (
    <>
      <MarketingHero headline={${copy}.hero.headline} body={${copy}.hero.body} cta={${copy}.hero.cta} />
      <MarketingFeatureGrid items={${copy}.features} />
    </>
  );
}
`;
    const report = findDuplication([
      { file: 'pricing/page.tsx', source: page('PricingPage', 'PRICING_COPY') },
      { file: 'product/page.tsx', source: page('ProductPage', 'PRODUCT_COPY') },
    ]);
    expect(report.files).toEqual({});
    expect(report.groups).toEqual([]);
  });

  it('passes one section rendered many times from data', () => {
    const report = findDuplication([
      {
        file: 'features/page.tsx',
        source: `
import { FeatureSection } from '~/sections/FeatureSection';
import { FEATURE_PAGES } from '@/data/marketing/featurePages';

export default function FeaturesPage() {
  return FEATURE_PAGES.map(page => <FeatureSection key={page.id} {...page} />);
}
`,
      },
      {
        file: 'components/FeatureSection.tsx',
        source: featureSection({
          component: 'FeatureSection',
          copy: 'props',
          eyebrow: 'feature',
          className: 'py-24',
        }),
      },
    ]);
    expect(report.files).toEqual({});
  });

  it('passes unrelated sections of similar size', () => {
    const faq = `
export function Faq({ items }: { items: readonly { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <dl className='divide-y'>
      {items.map((item, index) => (
        <div key={item.q}>
          <dt>
            <button type='button' aria-expanded={open === index} onClick={() => setOpen(open === index ? null : index)}>
              {item.q}
            </button>
          </dt>
          {open === index ? <dd className='pb-4'>{item.a}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
`;
    const report = findDuplication([
      { file: 'Faq.tsx', source: faq },
      {
        file: 'Features.tsx',
        source: featureSection({
          component: 'Features',
          copy: 'FEATURE_COPY',
          eyebrow: 'feature',
          className: 'py-24',
        }),
      },
    ]);
    expect(report.files).toEqual({});
  });

  it('the ratchet tightens when duplication shrinks and passes when unchanged', () => {
    const source = featureSection({
      component: 'FeatureSection',
      copy: 'FEATURE_COPY',
      eyebrow: 'feature',
      className: 'py-24',
    });
    const before = findDuplication([
      { file: 'a.tsx', source },
      { file: 'b.tsx', source },
    ]);
    const baseline = buildBaseline(before, 'JOV-17662');
    expect(compareToBaseline(before, baseline)).toEqual({
      violations: [],
      tightened: null,
    });
    const after = findDuplication([
      { file: 'a.tsx', source },
      { file: 'b.tsx', source: 'export const B = 1;' },
    ]);
    const result = compareToBaseline(after, baseline);
    expect(result.violations).toEqual([]);
    expect(result.tightened?.files).toEqual({});
    expect(result.tightened?.totalDuplicatedTokens).toBe(0);
  });
});

describe('marketing duplication ratchet on the live tree', () => {
  it('scans every marketing lane root', () => {
    expect([...DUPLICATION_ROOTS]).toEqual([
      'apps/web/app/(home)',
      'apps/web/app/(marketing)',
      'apps/web/components/homepage',
      'apps/web/components/marketing',
    ]);
    const files = listDuplicationFiles(repoRoot);
    expect(files).toContain('apps/web/app/(home)/page.tsx');
    expect(files).toContain('apps/web/components/marketing/MarketingHero.tsx');
    expect(files.some(file => /\.(test|stories)\.tsx$/.test(file))).toBe(false);
  });

  it('blocks new or grown duplication against the shrink-only inventory', () => {
    const baseline = readBaseline();
    expect(baseline.schema).toBe(DUPLICATION_BASELINE_SCHEMA);
    expect(baseline.minTokens).toBe(DUPLICATION_MIN_TOKENS);
    expect(baseline.tighten).toBe('auto');
    expect(baseline.roots).toEqual([...DUPLICATION_ROOTS]);
    expect(baseline.totalDuplicatedTokens).toBe(
      Object.values(baseline.files).reduce(
        (sum, row) => sum + row.duplicatedTokens,
        0
      )
    );
    const { violations, tightened } = compareToBaseline(
      scanMarketingDuplication(repoRoot),
      baseline
    );
    if (tightened) {
      writeFileSync(baselinePath, `${JSON.stringify(tightened, null, 2)}\n`);
    }
    expect(violations).toEqual([]);
  });
});

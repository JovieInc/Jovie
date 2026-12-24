/**
 * Unit tests for the canonical-ui-label-casing ESLint rule.
 */

import { createRequire } from 'node:module';
import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';

const require = createRequire(import.meta.url);
const rule = require('./canonical-ui-label-casing.js');

RuleTester.describe = describe as typeof RuleTester.describe;
RuleTester.it = it as typeof RuleTester.it;

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2020,
    sourceType: 'module',
    parserOptions: {
      ecmaFeatures: { jsx: true },
    },
  },
});

const filename = '/project/apps/web/components/example/Example.tsx';

const pricingFilename =
  '/project/apps/web/components/organisms/PricingRecipeBody.tsx';

const marketingRouteFilename =
  '/project/apps/web/app/(marketing)/developers/page.tsx';

const marketingComponentFilename =
  '/project/apps/web/components/marketing/CliLandingPage.tsx';

ruleTester.run('canonical-ui-label-casing', rule, {
  valid: [
    {
      // Marketing headings use sentence case (JOV-17938).
      filename: pricingFilename,
      code: `<h2>Compare all features</h2>`,
    },
    {
      // The whole marketing tree uses sentence case for headings (JOV-17945).
      filename: marketingRouteFilename,
      code: `<h3>API authentication</h3>`,
    },
    {
      filename: marketingComponentFilename,
      code: `<h2>What you can do</h2>`,
    },
    {
      filename,
      code: `<Button>Copy Profile Link</Button>`,
    },
    {
      filename,
      code: `<CardTitle>Grow Your Audience</CardTitle>`,
    },
    {
      filename,
      code: `<CardDescription>Share your profile link on social media.</CardDescription>`,
    },
    {
      // Multi-sentence sentence-case copy: words after a sentence boundary may
      // legitimately be capitalized (regression for the layout.tsx metadata
      // false-positive). "AI" is an approved abbreviation.
      filename,
      code: `<CardDescription>Share your profile link. Fans can subscribe and AI keeps it current.</CardDescription>`,
    },
    {
      filename,
      code: `<span aria-label="Copy Profile Link" />`,
    },
    {
      // Hyphenated compounds: canonical Title Case keeps post-hyphen segments
      // lowercase ("Follow-up"). Regression — this exact form used to be
      // unsatisfiable (the word regex rejected every hyphenated word while
      // toCanonicalTitleCase produced this same string as the expected fix).
      filename,
      code: `const items = [{ label: 'Follow-up Delay (Hours)' }];`,
    },
    {
      filename,
      code: `const items = [{ label: 'Last Action' }];`,
    },
    {
      filename,
      code: `const issues = [{ label: '0 Tracks' }];`,
    },
    {
      filename,
      code: `const options = [{ label: 'Low (0-33)' }];`,
    },
    {
      filename,
      code: `toast.success('Member removed');`,
    },
    {
      filename,
      code: `<Button>LTV</Button>`,
    },
    {
      filename,
      code: `<Button>Install iOS Alpha</Button>`,
    },
    {
      filename,
      code: `
        function Example() {
          return (
            <>
              {/* ui-casing-allow: legacy label */}
              <Button>go back</Button>
            </>
          );
        }
      `,
    },
    {
      filename: '/project/apps/web/lib/utils/example.ts',
      code: `const label = 'open profile';`,
    },
    {
      filename: '/project/apps/web/components/example/Example.stories.tsx',
      code: `<Button>open profile</Button>`,
    },
    {
      // Payment brands keep their casing inside sentence-case descriptions.
      filename,
      code: `<SettingsActionRow description="Checking your Stripe connection and payout status." />`,
    },
    {
      filename,
      code: `<SettingsActionRow description="Connect Stripe to receive fan payments directly through Jovie. Stripe handles payment processing, payouts, and tax reporting." />`,
    },
  ],

  invalid: [
    {
      filename: pricingFilename,
      code: `<h2>Compare All Features</h2>`,
      errors: [{ messageId: 'useSentenceCase' }],
    },
    {
      filename: marketingRouteFilename,
      code: `<h3>Rate Limits</h3>`,
      errors: [{ messageId: 'useSentenceCase' }],
    },
    {
      filename: marketingComponentFilename,
      code: `<h2>CLI Reference</h2>`,
      errors: [{ messageId: 'useSentenceCase' }],
    },
    {
      filename,
      code: `<Button>copy profile link</Button>`,
      errors: [{ messageId: 'useTitleCase' }],
    },
    {
      filename,
      code: `<Button>Copy profile link</Button>`,
      errors: [{ messageId: 'useTitleCase' }],
    },
    {
      filename,
      code: `<Badge>LAST ACTION</Badge>`,
      errors: [{ messageId: 'useTitleCase' }],
    },
    {
      filename,
      code: `<CardDescription>Share Your Profile Link On Social Media.</CardDescription>`,
      errors: [
        {
          messageId: 'useSentenceCase',
          data: {
            contextLabel: '<CardDescription>',
            value: 'Share Your Profile Link On Social Media.',
            suggestion: 'Share your profile link on social media.',
          },
        },
      ],
    },
    {
      // A brand stays capitalized. The other mid-sentence capital is the fix.
      filename,
      code: `<SettingsActionRow description="Checking your Stripe Connection and payout status." />`,
      errors: [
        {
          messageId: 'useSentenceCase',
          data: {
            contextLabel: 'description prop',
            value: 'Checking your Stripe Connection and payout status.',
            suggestion: 'Checking your Stripe connection and payout status.',
          },
        },
      ],
    },
    {
      filename,
      code: `<input aria-label="go back" />`,
      errors: [{ messageId: 'useTitleCase' }],
    },
    {
      filename,
      code: `const columns = [{ header: 'last action' }];`,
      errors: [{ messageId: 'useTitleCase' }],
    },
    {
      filename,
      code: `const issues = [{ label: '0 tracks' }];`,
      errors: [{ messageId: 'useTitleCase' }],
    },
    {
      filename,
      code: `toast.error('Member Removed');`,
      errors: [
        {
          messageId: 'useSentenceCase',
          data: {
            contextLabel: 'toast message',
            value: 'Member Removed',
            suggestion: 'Member removed',
          },
        },
      ],
    },
    {
      filename,
      code: `<TooltipContent>High Intent</TooltipContent>`,
      errors: [
        {
          messageId: 'useSentenceCase',
          data: {
            contextLabel: '<TooltipContent>',
            value: 'High Intent',
            suggestion: 'High intent',
          },
        },
      ],
    },
  ],
});

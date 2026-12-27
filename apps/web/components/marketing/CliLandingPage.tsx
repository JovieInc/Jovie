// @coverage-via apps/web/tests/unit/marketing/cli-landing.test.tsx
import {
  FaqSection,
  MarketingContainer,
  MarketingHero,
  MarketingPageShell,
} from '@/components/marketing';
import { MarketingFooterCta } from '@/components/site/MarketingFooterCta';
import { APP_ROUTES } from '@/constants/routes';
import {
  CLI_HEADLINE,
  CLI_LINK_COMMAND,
  CLI_LINK_COMMAND_LABEL,
  CLI_PRIMARY_CTA_LABEL,
  CLI_SUBTITLE,
} from '@/data/cliLandingCopy';
import {
  CLI_DOCUMENTED_COMMANDS,
  CLI_FAQ_ITEMS,
  CLI_INSTALL_LEAD,
  CLI_INSTALL_QUICKSTART,
  CLI_INSTALL_TAGS,
  CLI_JAVASCRIPT_CLIENT,
  CLI_JOBS,
  CLI_MAINTAINER_NOTE,
  CLI_MCP_CLIENTS_HEADING,
  CLI_MCP_REMOTE_BODY,
  CLI_MCP_STDIO_BODY,
  CLI_MCP_STDIO_VERIFY,
  CLI_REFERENCE_HEADING,
  CLI_REFERENCE_INTRO,
  CLI_WORKFLOWS_HEADING,
  CLI_WORKFLOWS_INTRO,
} from '@/data/marketing/cliLandingCopy';
import { CliCopyCommandButton, CliLinkDemoPlayer } from './CliLinkDemoPlayer';

export {
  CLI_HEADLINE,
  CLI_LINK_COMMAND,
  CLI_LINK_DEMO_INPUT,
  CLI_PRIMARY_CTA_LABEL,
  CLI_SUBTITLE,
} from '@/data/cliLandingCopy';

export {
  CLI_DOCUMENTED_COMMANDS,
  CLI_FAQ_ITEMS,
} from '@/data/marketing/cliLandingCopy';

export function CliLandingPage() {
  return (
    <MarketingPageShell>
      <MarketingHero
        headingId='cli-hero-heading'
        headline={CLI_HEADLINE}
        subtitle={CLI_SUBTITLE}
        primaryCta={{
          label: CLI_PRIMARY_CTA_LABEL,
          href: '#install',
          testId: 'cli-hero-install',
        }}
        secondaryCta={{
          label: 'Public API',
          href: APP_ROUTES.DEVELOPERS,
          testId: 'cli-hero-developers',
        }}
        logos={false}
        align='left'
        media={<CliLinkDemoPlayer />}
        testId='marketing-section-hero'
        sectionVariant='split-screenshot-right'
        sectionOwner='apps/web/components/marketing/CliLandingPage.tsx'
      />
      <MarketingContainer width='page' className='pb-12'>
        <div className='flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-center'>
          <section
            className='min-w-0 flex-1 rounded-xl border border-subtle bg-surface-0 p-4 text-sm leading-relaxed text-primary-token'
            aria-label={CLI_LINK_COMMAND_LABEL}
            data-testid='cli-hero-command'
          >
            <pre className='whitespace-pre-wrap break-all'>
              <code>{CLI_LINK_COMMAND}</code>
            </pre>
          </section>
          <CliCopyCommandButton command={CLI_LINK_COMMAND} />
        </div>
      </MarketingContainer>

      <section
        data-testid='marketing-section-content-prose'
        data-marketing-variant='article-body'
        data-marketing-owner='apps/web/components/marketing/CliLandingPage.tsx'
      >
        <MarketingContainer width='page'>
          <MarketingContainer
            width='prose'
            className='mx-0 px-0 pb-20 sm:pb-28'
          >
            <div className='space-y-16'>
              <section
                id='install'
                aria-labelledby='install-heading'
                data-marketing-section='content-prose'
              >
                <h2
                  id='install-heading'
                  className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
                >
                  Install
                </h2>
                <p className='mt-4 text-base leading-relaxed text-secondary-token'>
                  {CLI_INSTALL_LEAD}
                </p>
                <pre
                  className='mt-6 overflow-x-auto rounded-xl border border-subtle bg-surface-0 p-5 text-sm leading-relaxed text-secondary-token'
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard entry point for horizontally scrollable code (axe scrollable-region-focusable)
                  tabIndex={0}
                >
                  <code>{CLI_INSTALL_QUICKSTART}</code>
                </pre>
                <div className='mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-secondary-token'>
                  {CLI_INSTALL_TAGS.map(tag => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              </section>

              <section id='commands' aria-labelledby='commands-heading'>
                <h2
                  id='commands-heading'
                  className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
                >
                  {CLI_WORKFLOWS_HEADING}
                </h2>
                <p className='text-pretty mt-4 text-base leading-relaxed text-secondary-token'>
                  {CLI_WORKFLOWS_INTRO}
                </p>
                <ul className='mt-6 space-y-6'>
                  {CLI_JOBS.map(item => (
                    <li key={item.title}>
                      <h3 className='text-pretty text-base font-semibold text-primary-token'>
                        {item.title}
                      </h3>
                      <p className='text-pretty mt-2 text-sm leading-relaxed text-secondary-token'>
                        {item.body}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>

              <section id='reference' aria-labelledby='reference-heading'>
                <h2
                  id='reference-heading'
                  className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
                >
                  {CLI_REFERENCE_HEADING}
                </h2>
                <p className='text-pretty mt-4 text-base leading-relaxed text-secondary-token'>
                  {CLI_REFERENCE_INTRO}
                </p>
                <dl className='mt-6 space-y-5'>
                  {CLI_DOCUMENTED_COMMANDS.map(item => (
                    <div key={item.command}>
                      <dt>
                        <code className='text-sm font-medium text-primary-token'>
                          {item.command}
                        </code>
                      </dt>
                      <dd className='mt-1 text-sm leading-relaxed text-secondary-token'>
                        {item.request}
                      </dd>
                    </div>
                  ))}
                </dl>
                <h3
                  id='mcp-clients'
                  className='text-balance mt-10 text-base font-semibold text-primary-token'
                >
                  {CLI_MCP_CLIENTS_HEADING}
                </h3>
                <p className='text-pretty mt-3 text-base leading-relaxed text-secondary-token'>
                  {CLI_MCP_REMOTE_BODY}
                </p>
                <p className='text-pretty mt-3 text-base leading-relaxed text-secondary-token'>
                  {CLI_MCP_STDIO_BODY}
                </p>
                <pre
                  className='mt-4 overflow-x-auto rounded-xl border border-subtle bg-surface-0 p-5 text-sm leading-relaxed text-secondary-token'
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard entry point for horizontally scrollable code (axe scrollable-region-focusable)
                  tabIndex={0}
                >
                  <code>{CLI_MCP_STDIO_VERIFY}</code>
                </pre>
                <h3
                  id='javascript-client'
                  className='text-balance mt-8 text-base font-semibold text-primary-token'
                >
                  {CLI_JAVASCRIPT_CLIENT.title}
                </h3>
                <p className='text-pretty mt-3 text-base leading-relaxed text-secondary-token'>
                  {CLI_JAVASCRIPT_CLIENT.description}
                </p>
                <pre
                  className='mt-4 overflow-x-auto rounded-xl border border-subtle bg-surface-0 p-5 text-sm leading-relaxed text-secondary-token'
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard entry point for horizontally scrollable code (axe scrollable-region-focusable)
                  tabIndex={0}
                >
                  <code>{CLI_JAVASCRIPT_CLIENT.install}</code>
                </pre>
                <pre className='mt-4 whitespace-pre-wrap wrap-anywhere rounded-xl border border-subtle bg-surface-0 p-5 text-sm leading-relaxed text-secondary-token'>
                  <code>{CLI_JAVASCRIPT_CLIENT.example}</code>
                </pre>
                <p className='mt-6 text-sm leading-relaxed text-secondary-token'>
                  {CLI_MAINTAINER_NOTE}
                </p>
              </section>
            </div>
          </MarketingContainer>
        </MarketingContainer>
      </section>

      <MarketingContainer width='page'>
        <MarketingContainer width='prose' className='mx-0 px-0 '>
          <FaqSection
            className='pb-24'
            sectionVariant='structured-data-list'
            items={[...CLI_FAQ_ITEMS]}
            heading='Questions'
            analyticsEventName='cli_faq_opened'
            analyticsProperties={{ source: 'cli' }}
          />
        </MarketingContainer>
      </MarketingContainer>

      <MarketingFooterCta
        sectionVariant='final-single-claim'
        ctaLabel={CLI_PRIMARY_CTA_LABEL}
        ctaHref='#install'
        ctaAnalyticsEvent='cli_install_cta'
        ctaAnalyticsSource='cli_page_footer'
        prefetch={false}
      />
    </MarketingPageShell>
  );
}

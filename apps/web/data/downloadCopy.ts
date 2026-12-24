/**
 * Public /download copy. The Mac download is the desktop app. Do not call it
 * native: the Swift app is still only planned. The page lists only what can
 * be downloaded today; the iPhone app is added when it is public.
 */
export const DOWNLOAD_COPY = {
  metadata: {
    title: 'Download Jovie',
    description:
      'Download the Jovie Mac app. Developer ID signed and notarized by Apple.',
    socialDescription:
      'Download the Jovie Mac app. Developer ID signed and notarized by Apple.',
  },
  eyebrow: 'Mac app available now',
  headline: 'Jovie, Installed Where You Work.',
  hero: 'The same Jovie account you use on the web, in your Dock.',
  heroDownload: 'Download for Mac',
  releasesAction: 'View releases',
  shots: {
    audience:
      'The Audience screen in Jovie, with the number of people and a growth chart',
    releases: 'The Releases screen in Jovie, with ten releases, newest first',
  },
  workflowTitle: 'Everything In Jovie, Closer.',
  workflowLead: 'Releases, links, audience data, and campaigns stay connected.',
  installTitle: 'Quiet After You Install.',
  installLead:
    'The app updates when you quit, so the next open is the latest version.',
  installFacts: [
    { label: 'Architecture', value: 'Apple Silicon or Intel Mac' },
    { label: 'Memory', value: '4 GB RAM minimum, 8 GB recommended' },
    { label: 'Disk Space', value: '500 MB free disk space' },
    { label: 'Network', value: 'Internet connection required' },
    { label: 'Security', value: 'Developer ID signed and Apple notarized' },
  ],
  faqHeading: 'Questions',
  faq: [
    {
      question: 'Is the Mac app safe?',
      answer:
        "Yes. Each release is signed with Jovie's Apple Developer ID and notarized by Apple before it is published. macOS verifies the app the first time you open it.",
    },
    {
      question: 'Does the app update itself?',
      answer:
        'Yes. Jovie checks for updates automatically and installs the latest version when you quit the app.',
    },
    {
      question: 'Does it work on Apple Silicon and Intel Macs?',
      answer:
        'Yes. Jovie for Mac is a universal app, so the same download works on both Apple Silicon and Intel Macs.',
    },
    {
      question: 'Do I need a Jovie account?',
      answer:
        'Yes. The Mac app connects to your existing Jovie workspace. You can sign in with the same account you use on jov.ie.',
    },
    {
      question: 'Where does the download come from?',
      answer:
        'The download button redirects to the latest signed Jovie release hosted on GitHub.',
    },
  ],
  footerCta: 'Download for Mac',
  legal: {
    hosted: 'Releases are hosted on',
    hostLabel: 'GitHub',
    agree: 'By downloading the app you agree to the',
    terms: 'Terms of Service',
    and: 'and',
    privacy: 'Privacy Policy',
  },
} as const;

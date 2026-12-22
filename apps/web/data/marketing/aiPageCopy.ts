/** /ai marketing copy (copy-in-data; not raw JSX literals). */
export const AI_PAGE_COPY = {
  hero: {
    eyebrow: 'Profile personalization',
    lede: 'Help visitors find your latest release or upcoming show. Jovie uses AI to decide what to feature and which action to show each visitor.',
    primaryCta: 'See Pricing',
    secondaryCta: 'Contact The Team',
  },
  features: [
    {
      id: 'returning-visitors',
      title: 'Welcome returning visitors',
      body: 'Give returning visitors a next step based on what Jovie knows about their previous visits.',
    },
    {
      id: 'next-step',
      title: 'Make the next step clear',
      body: 'Put a relevant action up front so visitors can listen, subscribe, tip, shop for merch, or get tickets.',
    },
    {
      id: 'visitor-actions',
      title: 'See what visitors do',
      body: 'See what people view, what they click, and which actions they take on your profile.',
    },
    {
      id: 'next-visit',
      title: 'Improve the next visit',
      body: 'Jovie uses those signals to improve what your profile shows on future visits.',
    },
  ],
  launch: {
    heading: 'What your profile can do at launch',
    items: [
      'Show a different primary action to new and recognized visitors.',
      'Send Spotify listeners straight to Spotify.',
      'See signals of interest in subscribing, tipping, and coming back.',
      'Measure what visitors do after they land on your profile.',
    ],
  },
  footerCtaLabel: 'See Pricing',
} as const;

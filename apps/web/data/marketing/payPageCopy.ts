/** /pay marketing copy (copy-in-data; not raw JSX literals). */
export const PAY_PAGE_COPY = {
  metadata: {
    title: 'Turn every payment into a follower',
    description:
      'Scan the code, pay in seconds, and tap Get Updates to hear what comes next. Perfect for market stalls, service providers, live events, and pop-up shops.',
  },
  howItWorks: {
    title: 'Three steps to your first follower.',
    support: 'Put a QR code where people already pay.',
    steps: [
      'Get your QR code',
      'They scan and pay',
      'They can tap Get Updates to hear from you',
    ],
  },
  benefits: {
    title: 'Payments are just the beginning.',
    support: 'Someone pays in seconds and lands on your profile.',
  },
  useCases: {
    title: 'Perfect for every setup.',
    support: 'Anyone who wants more can join your audience.',
    labels: [
      'Market stalls',
      'Service providers',
      'Live events',
      'Pop-up shops',
    ],
  },
  close: {
    title: 'Start turning payments into followers.',
    support: 'Keep the QR code simple and the next step clear.',
  },
} as const;

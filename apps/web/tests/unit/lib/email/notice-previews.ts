import {
  type Notice,
  renderNotice,
} from '@/lib/email/templates/billing-identity';
export function noticePreviews(
  artistName: string,
  profileUrl: string,
  asset: (path: string) => string
) {
  const sampleDate = new Date('2031-01-26T12:00:00Z');
  const previews: Notice[] = [
    { purpose: 'failed', amount: '$12.34', publicPage: true },
    { purpose: 'ended', amount: '$12.34' },
    { purpose: 'cancelled', end: sampleDate },
    {
      purpose: 'subscription_refund',
      amount: '$12.34',
      date: sampleDate,
      charged: sampleDate,
      receipt: 'NV-0001',
      card: 'Visa ending 4242',
      ended: true,
    },
    {
      purpose: 'yearly',
      amount: '$12',
      interval: 'month',
      renewal: sampleDate,
    },
    { purpose: 'public-unchecked', url: profileUrl, cover: asset('/demo.jpg') },
    { purpose: 'public', url: profileUrl, cover: asset('/demo.jpg') },
    { purpose: 'more', url: asset('/claim/status'), code: 'AB7K42' },
    { purpose: 'turned-down', artist: artistName, refunded: '$12.34' },
  ];

  return previews.map(data => ({
    id: data.purpose,
    file: 'lib/email/templates/billing-identity.ts',
    fromArtist: false,
    build: () => renderNotice(data, artistName),
  }));
}

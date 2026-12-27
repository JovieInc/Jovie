const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';

export const IN_APP_BROWSERS = [
  [
    'Instagram on iPhone',
    `${IPHONE} Instagram 360.0.0.30.109 (iPhone16,1; iOS 18_1; en_US; en; scale=3.00; 1179x2556; 670000000)`,
  ],
  [
    'Instagram on Android',
    `${ANDROID} Instagram 360.0.0.46.111 Android (35/15; 420dpi; 1080x2274; Google; Pixel 9; tokay; tokay; en_US; 670000000)`,
  ],
  ['WhatsApp on iPhone', `${IPHONE} WhatsApp/24.24.78`],
  ['WhatsApp on Android', `${ANDROID} WhatsApp/2.24.25.80`],
] as const;

export const META_CRAWLERS = [
  [
    "Facebook's link-preview fetcher",
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  ],
  ['Facebot', 'Facebot/1.0'],
  ["WhatsApp's link-preview fetcher", 'WhatsApp/2.24.25.80 A'],
  [
    'the bare Instagram app agent',
    'Instagram 123.0.0.0.123 (iPhone; iOS 14.0; Scale/2.00)',
  ],
  [
    'a fetcher posing as an in-app browser',
    `${IPHONE} Instagram 360.0.0.30.109 facebookexternalhit/1.1`,
  ],
] as const;

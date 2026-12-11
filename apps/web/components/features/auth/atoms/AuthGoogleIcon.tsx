import { GOOGLE_BRAND_COLORS } from '@/constants/platforms/brand-colors';

const googleFill = (color: keyof typeof GOOGLE_BRAND_COLORS) =>
  `#${GOOGLE_BRAND_COLORS[color]}`;

export interface AuthGoogleIconProps {
  readonly className?: string;
}

/**
 * Official full-color Google G. Google's brand rules prohibit a monochrome G
 * on product sign-in buttons.
 */
export function AuthGoogleIcon({ className }: Readonly<AuthGoogleIconProps>) {
  return (
    <svg
      viewBox='0 0 24 24'
      aria-hidden='true'
      className={className ?? 'h-4 w-4'}
      fill='none'
      data-auth-google-icon='full-color'
    >
      <path
        d='M21.6 12.2727C21.6 11.6182 21.5455 11 21.4364 10.4H12V14.2818H17.4C17.1636 15.5091 16.4727 16.5455 15.4364 17.2V19.7182H18.6727C20.5636 17.9636 21.6 15.3182 21.6 12.2727Z'
        fill={googleFill('blue')}
      />
      <path
        d='M12 22C14.7 22 16.9636 21.1091 18.6727 19.7182L15.4364 17.2C14.5455 17.8 13.4091 18.1636 12 18.1636C9.4 18.1636 7.2 16.4091 6.4 14.0364H3.07273V16.6273C4.77273 19.9727 8.23636 22 12 22Z'
        fill={googleFill('green')}
      />
      <path
        d='M6.4 14.0364C6.2 13.4364 6.09091 12.8 6.09091 12.1455C6.09091 11.4909 6.2 10.8545 6.4 10.2545V7.66364H3.07273C2.36364 9.07273 2 10.6727 2 12.1455C2 13.6182 2.36364 15.2182 3.07273 16.6273L6.4 14.0364Z'
        fill={googleFill('yellow')}
      />
      <path
        d='M12 6.12727C13.5455 6.12727 14.9273 6.65455 16.0182 7.69091L18.7455 4.96364C16.9636 3.29091 14.7 2.29091 12 2.29091C8.23636 2.29091 4.77273 4.31818 3.07273 7.66364L6.4 10.2545C7.2 7.88182 9.4 6.12727 12 6.12727Z'
        fill={googleFill('red')}
      />
    </svg>
  );
}

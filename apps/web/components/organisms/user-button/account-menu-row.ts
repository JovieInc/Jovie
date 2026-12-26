import styles from './account-menu.module.css';

export const ACCOUNT_MENU_ROW_CLASS = styles.row;

// JOV-16959 uses sentence case on both account surfaces, with the legal page titles preserved.
export const ACCOUNT_MENU_LABELS = {
  switchWorkspace: 'Switch workspace',
  helpCenter: 'Help center',
  shortcuts: 'Keyboard shortcuts',
  mac: 'Get the Mac app',
  ios: 'Install iOS alpha',
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
  cookies: 'Cookie Policy',
  cookieSettings: 'Cookie settings',
  legal: 'Privacy and terms',
  feedback: 'Send feedback',
  signOut: 'Sign out',
  close: 'Close account menu',
  hideEarnings: 'Hide earnings',
  billing: 'Billing',
  upgrade: 'Upgrade',
  settings: 'Settings',
  help: 'Help',
} as const;

export type EmulateService =
  | 'stripe'
  | 'resend'
  | 'google'
  | 'apple'
  | 'slack'
  | 'ai';

export interface EmulatorOptions {
  services: readonly EmulateService[];
  appUrl: string;
  stripe?: { duplicate?: boolean; outOfOrder?: boolean };
}

export interface Emulators {
  env: Record<string, string>;
  url(service: EmulateService): string;
  reset(): Promise<void>;
  close(): Promise<void>;
}

export declare function startEmulators(
  options: EmulatorOptions
): Promise<Emulators>;

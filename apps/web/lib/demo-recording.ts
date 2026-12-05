const DEMO_RECORDING_ENABLED_VALUE = '1';

declare global {
  interface Window {
    __JOVIE_DEMO_RECORDING__?: boolean | string;
  }
}

function isEnabled(value: boolean | string | undefined): boolean {
  return value === true || value === DEMO_RECORDING_ENABLED_VALUE;
}

function getRuntimeHtmlDatasetValue(key: 'demoRecording'): string | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }

  return document.documentElement.dataset[key] || undefined;
}

function getRuntimeWindowFlagValue(
  key: '__JOVIE_DEMO_RECORDING__'
): boolean | string | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }

  return window[key];
}

export function isDemoRecordingServer(): boolean {
  return (
    isEnabled(process.env.DEMO_RECORDING) ||
    isEnabled(process.env.NEXT_PUBLIC_DEMO_RECORDING)
  );
}

export function isDemoRecordingClient(): boolean {
  return (
    isEnabled(process.env.NEXT_PUBLIC_DEMO_RECORDING) ||
    isEnabled(getRuntimeWindowFlagValue('__JOVIE_DEMO_RECORDING__')) ||
    isEnabled(getRuntimeHtmlDatasetValue('demoRecording'))
  );
}

export function isDevChromeDisabledServer(): boolean {
  return isEnabled(process.env.NEXT_DISABLE_TOOLBAR);
}

interface RootLayoutChromeStateInput {
  readonly isDemoRecording?: boolean;
}

interface RootLayoutChromeState {
  readonly isDemoRecording: boolean;
  readonly isDevChromeDisabled: boolean;
  readonly shouldRenderCookieBanner: boolean;
}

export function getRootLayoutChromeState({
  isDemoRecording = isDemoRecordingServer(),
}: RootLayoutChromeStateInput = {}): RootLayoutChromeState {
  const isDevChromeDisabled = isDevChromeDisabledServer();

  return {
    isDemoRecording,
    isDevChromeDisabled,
    shouldRenderCookieBanner: !(isDemoRecording || isDevChromeDisabled),
  };
}

export interface SavePageAuth {
  readonly page:
    | { step: 'save' | 'email' }
    | { step: 'code'; email: string; sent: number };
  readonly openEmail: () => void;
  readonly sent: (email: string) => void;
  readonly providerFailed: (failed: boolean) => void;
  readonly wrong: (wrong: boolean) => void;
  readonly start: () => boolean;
  readonly complete: () => void;
}

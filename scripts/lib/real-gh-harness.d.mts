/**
 * Types for the contract-faithful real-`gh` harness (JOV-7698). The
 * implementation is plain `.mjs`; this declaration exists so TypeScript
 * consumers import the harness directly instead of casting it through
 * `unknown`, which the type-safety ratchet forbids in new files.
 */

export declare const GH_FAKE_HOST: 'github.localhost';

export declare const REAL_GH_HARNESS_TIMEOUT_MS: Readonly<{
  local: number;
  ci: number;
}>;

export declare function realGhHarnessTimeoutMs(
  env?: Record<string, string | undefined>
): number;

export declare function resolveRealGh(): string | null;

export declare function realGhVersion(gh?: string | null): string | null;

export declare function realGhOnlyDirectory(
  binary: string,
  platform?: string
): string | null;

export declare function storedZip(files: Record<string, string>): Buffer;

export type RealGhRoute = (path: string) => {
  status?: number;
  headers?: Record<string, string>;
  body: unknown;
} | null;

export type RealGhHarnessOptions = {
  script: string;
  env?: Record<string, string | undefined>;
  route: RealGhRoute;
  gh?: string;
  allowCallerGhOverride?: boolean;
  timeoutMs?: number;
};

export type RealGhHarnessResult = {
  code: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  requests: string[];
};

export declare function runWithRealGh(
  options: RealGhHarnessOptions
): Promise<RealGhHarnessResult>;

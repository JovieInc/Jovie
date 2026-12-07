import type { Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';

export type HomeGeometryStage =
  | 'initial'
  | 'after-style-restore'
  | 'after-idle'
  | 'after-keyframe';

type HomeRoute =
  | 'chat'
  | 'chat-thread'
  | 'dashboard'
  | 'library'
  | 'releases'
  | 'tasks'
  | 'onboarding'
  | 'sign-in'
  | 'app'
  | 'other';

interface HomeGeometryState {
  route: HomeRoute;
  documentRoute: HomeRoute | null;
  documentNavigation: NavigationTimingType | null;
  shell: boolean;
  workspace: boolean;
  welcome: boolean;
  composer: boolean;
  interactiveComposer: boolean;
  chatLoading: boolean;
  conversationLoading: boolean;
  chatError: boolean;
  profileError: boolean;
}

export interface HomeGeometryCheckpoint {
  stage: HomeGeometryStage;
  state: HomeGeometryState;
}

interface GeometryOptions {
  frames?: number;
  timeout?: number;
}

interface HomeGeometryOptions extends GeometryOptions {
  stage: HomeGeometryStage;
  previous?: HomeGeometryCheckpoint;
}

/**
 * Wait until the element's rect and every ancestor's client box stop moving.
 * The composer surface uses Motion layout="size", so a draft change (for
 * example clearing a multi-line starter) tweens its height; auditing mid-tween
 * reads a fractional, clipped box that is not a layout defect. This waits for
 * the motion to finish and never relaxes the geometry assertion itself.
 * Passing a Home stage also captures a bounded diagnostic checkpoint.
 */
export function waitForStableGeometry(
  page: Page,
  selector: string,
  options: HomeGeometryOptions
): Promise<HomeGeometryCheckpoint>;
export function waitForStableGeometry(
  page: Page,
  selector: string,
  options?: GeometryOptions
): Promise<void>;
export async function waitForStableGeometry(
  page: Page,
  selector: string,
  {
    stage,
    previous,
    frames = 12,
    timeout = 5_000,
  }: Partial<HomeGeometryOptions> = {}
): Promise<HomeGeometryCheckpoint | void> {
  return page.evaluate(
    ({ selector, stage, previous, frames, timeout, routes }) =>
      new Promise<HomeGeometryCheckpoint | void>((resolve, reject) => {
        const routeFor = (path: string): HomeRoute => {
          if (path === routes.chat) return 'chat';
          if (path.startsWith(`${routes.chat}/`)) return 'chat-thread';
          if (path === routes.app) return 'dashboard';
          if (path === routes.library) return 'library';
          if (path === routes.releases) return 'releases';
          if (path === routes.tasks) return 'tasks';
          if (path === routes.start) return 'onboarding';
          if (path === routes.signIn) return 'sign-in';
          if (path.startsWith(`${routes.app}/`)) return 'app';
          return 'other';
        };
        const readState = (current: Element | null): HomeGeometryState => {
          // Navigation timing keeps the document's initial URL across history changes.
          const navigation = performance.getEntriesByType('navigation')[0] as
            | PerformanceNavigationTiming
            | undefined;
          const present = (testId: string) =>
            document.querySelector(`[data-testid="${testId}"]`) !== null;
          return {
            route: routeFor(location.pathname),
            documentRoute:
              navigation && URL.canParse(navigation.name)
                ? routeFor(new URL(navigation.name).pathname)
                : null,
            documentNavigation: navigation?.type ?? null,
            shell: present('app-shell-scroll'),
            workspace: present('chat-workspace'),
            welcome: present('chat-empty-state-greeting-text'),
            composer: current !== null,
            interactiveComposer:
              current?.getAttribute('data-interactive-ready') === 'true',
            chatLoading: present('chat-loading'),
            conversationLoading: present('chat-loading-conversation-skeleton'),
            chatError: present('chat-error-state'),
            profileError: present('chat-profile-error-state'),
          };
        };
        let firstSample: HomeGeometryState | null = null;
        let firstMissing: HomeGeometryState | null = null;
        let element: Element | null = null;
        let baseline: { rect: number[]; clientHeight: number }[] = [];
        let samples = 0;
        let stableFrames = 0;
        let longestStableWindow = 0;
        let missingFrames = 0;
        let changedTreeFrames = 0;
        let movedRectFrames = 0;
        let changedClientHeightFrames = 0;
        let request: number;
        const timer = window.setTimeout(() => {
          cancelAnimationFrame(request);
          const message = `Geometry did not settle for ${selector} at ${innerWidth}×${innerHeight} within ${timeout}ms (${samples} samples, ${longestStableWindow}/${frames} consecutive stable frames, ${missingFrames} missing, ${changedTreeFrames} changed tree, ${movedRectFrames} moved rect, ${changedClientHeightFrames} changed client height)`;
          if (!stage) {
            reject(new Error(message));
            return;
          }
          const context = JSON.stringify({
            stage,
            previous: previous ?? null,
            firstSample,
            firstMissing,
            final: readState(document.querySelector(selector)),
          });
          reject(new Error(`${message}\nHome geometry context: ${context}`));
        }, timeout);

        const sample = () => {
          samples += 1;
          const current = document.querySelector(selector);
          if (stage) {
            firstSample ??= readState(current);
            if (!current) firstMissing ??= readState(current);
          }
          const geometry: typeof baseline = [];
          for (let node = current; node; node = node.parentElement) {
            const rect = node.getBoundingClientRect();
            geometry.push({
              rect: [rect.left, rect.top, rect.width, rect.height],
              clientHeight: node.clientHeight,
            });
          }

          // Compare against the start of the stable window so slow drift
          // cannot accumulate across frames. A subpixel change can cross an
          // integer clientHeight boundary while the rect still stays stable.
          const sameTree =
            current === element && geometry.length === baseline.length;
          const rectsStable =
            sameTree &&
            geometry.every(({ rect }, index) =>
              rect.every(
                (value, axis) =>
                  Math.abs(value - baseline[index].rect[axis]) <= 0.5
              )
            );
          const clientHeightsStable =
            sameTree &&
            geometry.every(
              ({ clientHeight }, index) =>
                Math.abs(clientHeight - baseline[index].clientHeight) <= 1
            );

          if (current && rectsStable && clientHeightsStable) {
            stableFrames += 1;
            longestStableWindow = Math.max(longestStableWindow, stableFrames);
            if (stableFrames >= frames) {
              window.clearTimeout(timer);
              resolve(stage ? { stage, state: readState(current) } : undefined);
              return;
            }
          } else {
            if (!current) missingFrames += 1;
            else if (!sameTree) changedTreeFrames += 1;
            else if (!rectsStable) movedRectFrames += 1;
            else changedClientHeightFrames += 1;
            element = current;
            baseline = geometry;
            stableFrames = 0;
          }
          request = requestAnimationFrame(sample);
        };
        request = requestAnimationFrame(sample);
      }),
    {
      selector,
      stage,
      previous,
      frames,
      timeout,
      routes: {
        chat: APP_ROUTES.CHAT,
        start: APP_ROUTES.START,
        signIn: APP_ROUTES.SIGNIN,
        app: APP_ROUTES.DASHBOARD,
        library: APP_ROUTES.DASHBOARD_LIBRARY,
        releases: APP_ROUTES.RELEASES,
        tasks: APP_ROUTES.TASKS,
      },
    }
  );
}

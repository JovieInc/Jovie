import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShellFrameDedupe } from './AppShellFrameDedupe';

function paintedRect(): DOMRect {
  return {
    width: 800,
    height: 600,
    top: 0,
    left: 0,
    bottom: 600,
    right: 800,
    x: 0,
    y: 0,
    toJSON() {
      return {};
    },
  } as DOMRect;
}

function paint(node: HTMLElement | null) {
  if (!node) return;
  node.getBoundingClientRect = () => paintedRect();
}

function unpainted(node: HTMLElement | null) {
  if (!node) return;
  node.getBoundingClientRect = () =>
    ({
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    }) as DOMRect;
}

async function flushAnimationFrame() {
  await act(async () => {
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => resolve());
    });
  });
}

describe('AppShellFrameDedupe streamed placeholder', () => {
  it('drops a streamed placeholder once the live frame has painted', async () => {
    render(
      <>
        <AppShellFrameDedupe />
        <div data-testid='placeholder-frame' data-app-shell-placeholder='true'>
          <main>
            <section data-testid='dashboard-audience-table'>
              Placeholder audience
            </section>
          </main>
        </div>
        <div data-testid='live-frame' data-app-shell-frame='true' ref={paint}>
          <main id='main-content'>
            <section data-testid='dashboard-audience-table'>
              Live audience
            </section>
          </main>
        </div>
      </>
    );
    // Callback refs can land after the first layout pass in this renderer.
    // The dedupe effect already schedules a second pass on animation frame.
    await flushAnimationFrame();

    expect(screen.getAllByTestId('dashboard-audience-table')).toHaveLength(1);
    expect(screen.getByTestId('dashboard-audience-table')).toHaveTextContent(
      'Live audience'
    );
    expect(screen.getByTestId('placeholder-frame')).not.toHaveAttribute(
      'data-app-shell-placeholder'
    );
    expect(screen.getByTestId('placeholder-frame')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('keeps the streamed placeholder until the live frame has a painted box', async () => {
    render(
      <>
        <AppShellFrameDedupe />
        <div
          data-testid='placeholder-frame'
          data-app-shell-placeholder='true'
          ref={paint}
        >
          <section data-testid='dashboard-audience-table'>
            Placeholder audience
          </section>
        </div>
        <div
          data-testid='live-frame'
          data-app-shell-frame='true'
          ref={unpainted}
        >
          <section data-testid='dashboard-audience-table'>
            Live audience
          </section>
        </div>
      </>
    );
    await flushAnimationFrame();

    expect(screen.getByTestId('placeholder-frame')).toHaveAttribute(
      'data-app-shell-placeholder',
      'true'
    );
    expect(screen.getAllByTestId('dashboard-audience-table')).toHaveLength(1);
    expect(screen.getByTestId('dashboard-audience-table')).toHaveTextContent(
      'Placeholder audience'
    );
  });

  it('leaves one audience table while the live frame is still hidden', async () => {
    render(
      <>
        <AppShellFrameDedupe />
        <div
          data-testid='placeholder-frame'
          data-app-shell-placeholder='true'
          ref={paint}
        >
          <main>
            <section data-testid='dashboard-audience-table'>
              Placeholder audience
            </section>
          </main>
        </div>
        <div hidden>
          <div data-testid='live-frame' data-app-shell-frame='true' ref={paint}>
            <main id='main-content'>
              <section data-testid='dashboard-audience-table'>
                Live audience
              </section>
            </main>
          </div>
        </div>
      </>
    );
    await flushAnimationFrame();

    expect(screen.getByTestId('placeholder-frame')).toHaveAttribute(
      'data-app-shell-placeholder',
      'true'
    );
    expect(screen.getAllByTestId('dashboard-audience-table')).toHaveLength(1);
    expect(screen.getByTestId('dashboard-audience-table')).toHaveTextContent(
      'Placeholder audience'
    );
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(document.querySelector('#main-content')).not.toBeNull();
  });

  it('restores the live audience table once the hidden live frame paints', async () => {
    const { rerender } = render(
      <>
        <AppShellFrameDedupe />
        <div
          data-testid='placeholder-frame'
          data-app-shell-placeholder='true'
          ref={paint}
        >
          <main>
            <section data-testid='dashboard-audience-table'>
              Placeholder audience
            </section>
          </main>
        </div>
        <div hidden>
          <div data-testid='live-frame' data-app-shell-frame='true' ref={paint}>
            <main id='main-content'>
              <section data-testid='dashboard-audience-table'>
                Live audience
              </section>
            </main>
          </div>
        </div>
      </>
    );
    await flushAnimationFrame();

    rerender(
      <>
        <AppShellFrameDedupe />
        <div
          data-testid='placeholder-frame'
          data-app-shell-placeholder='true'
          ref={paint}
        >
          <main>
            <section data-testid='dashboard-audience-table'>
              Placeholder audience
            </section>
          </main>
        </div>
        <div>
          <div data-testid='live-frame' data-app-shell-frame='true' ref={paint}>
            <main id='main-content'>
              <section data-testid='dashboard-audience-table'>
                Live audience
              </section>
            </main>
          </div>
        </div>
      </>
    );
    await flushAnimationFrame();

    expect(screen.getAllByTestId('dashboard-audience-table')).toHaveLength(1);
    expect(screen.getByTestId('dashboard-audience-table')).toHaveTextContent(
      'Live audience'
    );
  });
});

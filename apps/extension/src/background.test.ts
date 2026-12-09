import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

it('opens the side panel for the clicked tab window without reconfiguring browser behavior', async () => {
  vi.resetModules();
  const open = vi.fn().mockRejectedValue(new Error('Window closed'));
  const setPanelBehavior = vi.fn().mockResolvedValue(undefined);
  const installed = vi.fn();
  const clicked = vi.fn();
  vi.stubGlobal('chrome', {
    sidePanel: { open, setPanelBehavior },
    action: { onClicked: { addListener: clicked } },
    runtime: { onInstalled: { addListener: installed } },
  });

  await import('./background');
  installed.mock.calls[0]?.[0]();
  clicked.mock.calls[0]?.[0]({ windowId: 17 });
  clicked.mock.calls[0]?.[0]({});
  expect(setPanelBehavior).toHaveBeenCalledExactlyOnceWith({
    openPanelOnActionClick: true,
  });
  expect(open).toHaveBeenCalledExactlyOnceWith({ windowId: 17 });
});

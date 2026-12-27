import { Calendar } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import {
  DESKTOP_PROFILE_DESTINATION_ICONS,
  desktopProfileDestinationActivation,
} from './profile-desktop-navigation';

function ordinaryActivation(preventDefault: () => void) {
  return {
    button: 0,
    defaultPrevented: false,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    preventDefault,
  };
}

it('uses the plain calendar for Events', () => {
  expect(DESKTOP_PROFILE_DESTINATION_ICONS.tour).toBe(Calendar);
});

describe('desktopProfileDestinationActivation', () => {
  it('leaves modified and non-primary links to the browser', () => {
    const select = vi.fn();
    const preventDefault = vi.fn();
    const props = desktopProfileDestinationActivation(
      '/tim?mode=listen',
      select
    );
    const event = ordinaryActivation(preventDefault);
    for (const change of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { altKey: true },
      { button: 1 },
      { defaultPrevented: true },
    ]) {
      props.onClick({ ...event, ...change });
    }
    expect(preventDefault).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    props.onClick(event);
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledOnce();
  });

  it('keeps local controls as ordinary button actions', () => {
    const select = vi.fn();
    const preventDefault = vi.fn();
    const props = desktopProfileDestinationActivation(undefined, select);
    expect(props.href).toBeUndefined();
    props.onClick(ordinaryActivation(preventDefault));
    expect(preventDefault).not.toHaveBeenCalled();
    expect(select).toHaveBeenCalledOnce();
  });
});

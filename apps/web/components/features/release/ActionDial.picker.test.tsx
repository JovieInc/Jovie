import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  ACTION_DIAL_OPTIONS,
  actionDialTouch,
  mockActionDialMotion,
} from '@/tests/unit/release/ActionDial.test-helpers';
import { ActionDial } from './ActionDial';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('ignores a swipe click on the wheel without blocking the next action tap', () => {
  vi.useFakeTimers();
  mockActionDialMotion(true);
  const onSelect = vi.fn();
  const onActivate = vi.fn();
  render(
    <ActionDial
      layout='picker'
      options={ACTION_DIAL_OPTIONS}
      selectedId='spotify'
      actionLabel='Stream Now'
      groupLabel='Choose a streaming service'
      onSelect={onSelect}
      onActivate={onActivate}
    />
  );

  const wheel = screen.getByRole('listbox');
  actionDialTouch(wheel, 'pointerdown', 200, 0);
  actionDialTouch(wheel, 'pointermove', 148, 450);
  actionDialTouch(wheel, 'pointerup', 148, 500);
  fireEvent.click(screen.getByRole('option', { name: 'Deezer' }));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('apple');
  expect(onActivate).not.toHaveBeenCalled();

  const action = screen.getByRole('link', {
    name: 'Stream Now with Apple Music',
  });
  expect(action).toHaveAttribute('href', 'https://music.apple.com/song');
  actionDialTouch(action, 'pointerdown', 80, 510);
  actionDialTouch(action, 'pointerup', 80, 525);
  expect(fireEvent.click(action)).toBe(true);
  expect(onActivate).toHaveBeenCalledExactlyOnceWith('apple');
});

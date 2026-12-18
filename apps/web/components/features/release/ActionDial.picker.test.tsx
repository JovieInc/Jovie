import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_DIAL_OPTIONS,
  actionDialTouch,
  mockActionDialMotion,
} from '@/tests/unit/release/ActionDial.test-helpers';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ActionDial } from './ActionDial';

beforeEach(() => {
  localStorage.clear();
});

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

const link = () => screen.getByRole('link', { name: /^Stream Now with/ });

describe('ActionDial provider picker', () => {
  it('has one primary link and a named, visible selector with immediate keyboard selection', async () => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const { container } = render(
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
    const listbox = screen.getByRole('listbox', {
      name: 'Choose a streaming service',
    });
    expect(listbox).toHaveAccessibleDescription(
      'Use the Up and Down arrow keys to change services.'
    );
    expect(screen.getByRole('option', { selected: true })).toHaveStyle({
      opacity: '1',
    });
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(
      screen.queryByTestId('action-dial-selection')
    ).not.toBeInTheDocument();
    listbox.focus();
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(listbox).toHaveFocus();
    expect(listbox).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { selected: true }).id
    );
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('apple');
    expect(link()).toHaveAttribute('href', 'https://music.apple.com/song');
    expect(link()).toHaveAccessibleName('Stream Now with Apple Music');
    fireEvent.click(link());
    expect(onActivate).toHaveBeenCalledExactlyOnceWith('apple');
    await expectNoA11yViolations(container);
  });

  it('does not put a wheel on a single-provider action', () => {
    render(
      <ActionDial
        layout='picker'
        options={ACTION_DIAL_OPTIONS.slice(0, 1)}
        selectedId='spotify'
        actionLabel='Stream Now'
        groupLabel='Choose a streaming service'
        onSelect={vi.fn()}
      />
    );
    expect(link()).toHaveAttribute('href', 'https://open.spotify.com/song');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});

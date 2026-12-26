import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SettingsSection } from './SettingsSection';

afterEach(() => {
  delete document.documentElement.dataset.desktopRuntime;
});

it.each([false, true])(
  'renders one plain page title and the header action on desktop=%s',
  desktop => {
    if (desktop) document.documentElement.dataset.desktopRuntime = 'electron';
    const save = vi.fn();
    const { container } = render(
      <SettingsSection
        id='account'
        title='Account'
        headerAction={
          <button type='button' onClick={save}>
            Save
          </button>
        }
      >
        <p>Account controls</p>
      </SettingsSection>
    );
    expect(document.title).toBe('Account | Jovie');
    const headings = screen.getAllByRole('heading', { name: 'Account' });
    expect(headings).toHaveLength(1);
    expect(headings[0]?.tagName).toBe('H1');
    expect(headings[0]).toHaveClass('text-primary-token');
    if (desktop) {
      expect(headings[0]).toHaveClass('text-xl', 'font-medium');
    } else {
      expect(headings[0]).toHaveClass(
        'text-xl',
        'sm:text-base',
        'sm:pb-1',
        'font-semibold'
      );
      expect(headings[0]?.parentElement).toHaveAttribute(
        'data-top-spacing-owner',
        'shell-header'
      );
      expect(headings[0]?.parentElement).toHaveClass(
        'h-(--app-shell-header-height)'
      );
    }
    expect(screen.getByText('Account controls')).toBeVisible();
    const column = screen
      .getByText('Account controls')
      .closest('[data-settings-layout-column]');
    expect(column).toBeVisible();
    expect(column).not.toContainElement(headings[0] as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).toHaveBeenCalledOnce();
    // Web and the Mac app render the same body: no breadcrumb header, no
    // bordered page header and no description line under the title.
    expect(screen.queryByTestId('dashboard-header')).not.toBeInTheDocument();
    expect(container.querySelector('.border-b')).toBeNull();
    expect(container.querySelectorAll('p')).toHaveLength(1);
    // The Mac app renders the title INSIDE the draggable title-bar strip so
    // it shares the traffic-light band (native-band contract); web has no
    // such strip.
    const titlebar = screen.queryByTestId('settings-titlebar');
    if (desktop) {
      expect(titlebar).toHaveAttribute(
        'data-top-spacing-owner',
        'shell-header'
      );
      expect(titlebar).toHaveAttribute('data-electron-drag-region', 'true');
      expect(titlebar).toContainElement(headings[0] as HTMLElement);
    } else {
      expect(titlebar).not.toBeInTheDocument();
    }
  }
);

it('keeps its action within the same header row as the title', () => {
  render(
    <SettingsSection
      id='profile'
      title='Profile'
      headerAction={<button type='button'>View profile</button>}
    >
      <p>Profile controls</p>
    </SettingsSection>
  );
  const heading = screen.getByRole('heading', { name: 'Profile' });
  expect(heading.parentElement).toContainElement(
    screen.getByRole('button', { name: 'View profile' })
  );
});

it('keeps the large mobile page heading outside the back bar', () => {
  render(
    <SettingsSection
      id='account'
      title='Account'
      mobilePage={{
        title: 'Settings',
        backHref: '/app/presence',
        backLabel: 'Back To Profile',
      }}
    >
      Preferences
    </SettingsSection>
  );
  const bar = screen.getByTestId('dashboard-header');
  expect(bar).toHaveClass('h-(--app-shell-header-height)');
  expect(bar).toContainElement(
    screen.getByRole('link', { name: 'Back To Profile' })
  );
  expect(bar.nextElementSibling).toHaveAttribute(
    'data-shell-large-title',
    'true'
  );
  expect(screen.getByRole('heading', { name: 'Account' })).not.toHaveAttribute(
    'data-shell-large-title'
  );
  expect(bar.nextElementSibling).toBe(
    screen.getByRole('heading', { name: 'Settings' })
  );
});

import '../../styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { House, Music, Settings, UserRound, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { DashboardStoryProviders } from '@/.storybook/dashboard-fixtures';
import SettingsLayout from '@/app/app/(shell)/settings/layout';
import { RailToggleButton } from '@/components/atoms/RailToggleButton';
import { NavMenuItem } from '@/components/features/dashboard/dashboard-nav/NavMenuItem';
import { DashboardHeader } from '@/components/features/dashboard/organisms/DashboardHeader';
import { SettingsSection } from '@/components/features/dashboard/organisms/SettingsSection';
import { EntitySidebarShell } from '@/components/molecules/drawer/EntitySidebarShell';
import { RightDrawer } from '@/components/molecules/drawer/RightDrawer';
import { useRailPreview } from '@/components/shell/useRailPreview';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import { NAV_SHORTCUTS } from '@/lib/keyboard-shortcuts';
import { AppShellContentPanel } from './AppShellContentPanel';
import { AppShellFrame } from './AppShellFrame';
import { Sidebar, SidebarProvider } from './sidebar';

const meta: Meta<typeof AppShellFrame> = {
  title: 'Organisms/AppShellFrame',
  component: AppShellFrame,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    sidebar: <aside className='h-full w-56 p-4'>Navigation</aside>,
    header: <header className='px-3 py-2'>Library</header>,
    main: <div className='p-3'>Main content</div>,
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** Desktop elevation matrix sets `data-desktop-runtime=electron`, which mounts
 * `DesktopTitlebar` and inbox navigation from `DashboardDataContext`. */
function withDashboardShell(children: ReactNode) {
  return <DashboardStoryProviders>{children}</DashboardStoryProviders>;
}

export const Default: Story = {};

export const SidebarShortcutReveal: Story = {
  args: {
    containerClassName: 'h-dvh',
    sidebar: (
      <ul className='w-60 list-none p-3'>
        <NavMenuItem
          item={{
            id: 'library',
            name: 'Library',
            href: '/app/library',
            icon: Music,
            badge: <time className='text-2xs'>27d</time>,
          }}
          shortcut={NAV_SHORTCUTS.library}
          isActive={false}
        />
        <NavMenuItem
          item={{
            id: 'history',
            name: 'History',
            href: '/app/history',
            icon: Music,
            badge: <time className='text-2xs'>9d</time>,
          }}
          isActive={false}
        />
      </ul>
    ),
  },
};

export const ChatAmbientGradient: Story = {
  args: { chatAmbientGradient: true, containerClassName: 'h-dvh' },
};

/** Suspense placeholder: the frame paints without the live landmark id or
 * frame attribute while the signed-in shell resolves. */
export const LoadingPlaceholder: Story = {
  args: {
    placeholder: true,
    header: <header className='px-3 py-2'>Loading workspace</header>,
    main: (
      <div className='p-3' aria-busy='true'>
        Loading chat
      </div>
    ),
  },
};

export const WithInspector: Story = {
  args: {
    rightPanel: <aside className='h-full w-80 p-3'>Entity details</aside>,
  },
};

/** JOV-12565: a table surface reaches both main-pane edges; its first cell
 * sits on the 12px seam under the header. Non-table content keeps the inset. */
export const TableSurfaceFullBleed: Story = {
  args: {
    main: (
      <AppShellContentPanel
        frame='none'
        contentPadding='none'
        surfaceMode='table'
      >
        <div className='border-b border-subtle px-3 py-2'>Release title</div>
        <div className='border-b border-subtle px-3 py-2'>Second row</div>
      </AppShellContentPanel>
    ),
  },
};

export const HeaderAlignment: Story = {
  render: () =>
    withDashboardShell(
      <SidebarProvider>
        <AppShellFrame
          sidebar={
            <Sidebar collapsible='offcanvas'>
              <div className='p-3'>Jovie</div>
            </Sidebar>
          }
          header={
            <DashboardHeader
              breadcrumbs={[{ label: 'New Chat' }]}
              action={<Button type='button'>Help</Button>}
            />
          }
          main={<div className='p-4'>Main content</div>}
        />
      </SidebarProvider>
    ),
};

export const RouteOwnedHeader: Story = {
  render: () =>
    withDashboardShell(
      <SidebarProvider>
        <AppShellFrame
          sidebar={<Sidebar collapsible='offcanvas'>Jovie</Sidebar>}
          main={<Button type='button'>Route header action</Button>}
        />
      </SidebarProvider>
    ),
};

export const SettingsHeaderAlignment: Story = {
  render: () =>
    withDashboardShell(
      <SidebarProvider>
        <AppShellFrame
          sidebar={<Sidebar collapsible='offcanvas'>Jovie</Sidebar>}
          main={
            <SettingsLayout>
              <SettingsSection
                id='account'
                title='Account'
                description='Security, theme, and notifications.'
                headerAction={<Button type='button'>Save</Button>}
              >
                <p>Account settings</p>
              </SettingsSection>
            </SettingsLayout>
          }
        />
      </SidebarProvider>
    ),
};

function InspectorFixture({
  withPreview = false,
  withContext = false,
}: {
  readonly withPreview?: boolean;
  readonly withContext?: boolean;
}) {
  const [pinned, setPinned] = useState(false);
  const compact = useBreakpointDown('lg');
  const [contextArrived, setContextArrived] = useState(false);
  const occupied = withContext || contextArrived;
  useEffect(() => {
    const arrive = () => setContextArrived(true);
    window.addEventListener('story-chat-context-arrives', arrive);
    return () =>
      window.removeEventListener('story-chat-context-arrives', arrive);
  }, []);
  // Production wiring (PreviewPanelContext + ProfileContactSidebar): hover or
  // focus on the toggle previews the rail as an overlay; a press pins it and
  // the route yields.
  const { isPreview, isFloating, dismissPreview } = useRailPreview({
    side: 'right',
    pinned,
    enabled: withPreview && !compact,
  });
  const open = pinned || isPreview;
  const presentation = isFloating && !occupied ? 'overlay' : 'push';
  const setOpen = (next: boolean | ((value: boolean) => boolean)) => {
    dismissPreview();
    setPinned(value => (typeof next === 'function' ? next(value) : next));
  };
  const drawer = (
    <RightDrawer
      id='story-inspector'
      data-testid='story-inspector'
      isOpen={open}
      width={400}
      presentation={presentation}
      ariaLabel='Work details'
      onKeyDown={event => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <div className='h-full overflow-auto p-4'>
        <Button type='button' onClick={() => setOpen(false)}>
          Close details
        </Button>
        <label className='block py-4'>
          Detail notes
          <input className='block w-full' defaultValue='Inspector draft' />
        </label>
        <p>
          {presentation === 'push'
            ? 'The open inspector is a column: the route yields its width.'
            : 'A transient preview floats over the route below its header.'}
        </p>
      </div>
    </RightDrawer>
  );
  return (
    <SidebarProvider defaultOpen={false}>
      <AppShellFrame
        containerClassName='h-dvh'
        sidebar={<Sidebar collapsible='offcanvas'>Navigation</Sidebar>}
        header={
          <div className='flex h-(--app-shell-header-height) items-center justify-between px-3'>
            <span>Work</span>
            <RailToggleButton
              side='right'
              open={open}
              pinned={pinned}
              previewTrigger={withPreview}
              openLabel={isPreview ? 'Pin details' : 'Collapse details'}
              closedLabel='Expand details'
              controlsId='story-inspector'
              onToggle={() => setOpen(value => (isPreview ? true : !value))}
            />
          </div>
        }
        main={
          <div
            data-testid='story-route-scroll'
            className='h-full overflow-auto'
          >
            <label className='block p-4'>
              Notes
              <textarea
                data-testid='story-route-notes'
                className='block w-full'
                defaultValue='Keep this draft'
              />
            </label>
            <div className='p-4' style={{ height: 1600 }}>
              Scrollable work content
            </div>
          </div>
        }
        rightPanel={
          occupied ? (
            <div className='system-b-chat-entity-right-panel-shell flex-col'>
              <div
                className='system-b-chat-entity-panel-context-divider shrink-0 p-3'
                data-rail-context-occupied='true'
                data-testid='story-chat-rail-context'
              >
                Release context
              </div>
              <div className='min-h-0 flex-1'>{drawer}</div>
            </div>
          ) : (
            drawer
          )
        }
      />
    </SidebarProvider>
  );
}

/** Open/pinned inspector pushes the route (founder call 2026-11-08). */
export const PushInspector: Story = {
  render: () => <InspectorFixture />,
};

/** Hover/focus on the toggle previews the rail over the route (no push);
 * pressing it pins the rail and the route yields with the same motion. */
export const PreviewOverlayInspector: Story = {
  render: () => <InspectorFixture withPreview />,
};

/** A chat release context already occupies the in-flow rail without a drawer. */
export const OccupiedContextInspector: Story = {
  render: () => <InspectorFixture withPreview withContext />,
};

const destinations = [
  { name: 'Home', icon: House },
  { name: 'Profile', icon: UserRound },
  { name: 'Library', icon: Music },
  { name: 'Audience', icon: Users },
  { name: 'Settings', icon: Settings },
];
const listeners = [
  'Ari Lake',
  'Pia Mora',
  'Emil North',
  'Mira West',
  'Noa Vale',
  'Alex Finch',
  'Jo Reed',
  'Kit Miro',
];
const visits = Array.from({ length: 80 }, (_, i) => 80 - i);
const cities = [
  'Lisbon',
  'Seattle',
  'Berlin',
  'Melbourne',
  'London',
  'Toronto',
  'Oslo',
];

function WindowFixture() {
  const [details, setDetails] = useState(false);
  return (
    <SidebarProvider defaultOpen={false}>
      <AppShellFrame
        sidebar={
          <Sidebar collapsible='offcanvas'>
            <ul className='list-none p-2'>
              {destinations.map(({ name, icon }) => (
                <NavMenuItem
                  key={name}
                  item={{
                    name,
                    icon,
                    href: '/app/' + name.toLowerCase(),
                    id: name.toLowerCase(),
                  }}
                  isActive={name === 'Audience'}
                />
              ))}
            </ul>
          </Sidebar>
        }
        header={
          <DashboardHeader
            breadcrumbs={[{ label: 'Audience' }]}
            railToggle={
              <RailToggleButton
                side='right'
                open={details}
                openLabel='Hide details'
                closedLabel='Show details'
                onToggle={() => setDetails(!details)}
              />
            }
            action={
              <Button size='sm' variant='secondary'>
                Export
              </Button>
            }
          />
        }
        main={
          <AppShellContentPanel
            frame='none'
            contentPadding='none'
            surfaceMode='table'
          >
            <div
              className='min-h-0 overflow-y-auto'
              data-testid='listener-scroll'
            >
              <table className='w-full text-left text-xs'>
                <thead className='text-tertiary-token'>
                  <tr>
                    {['Listener', 'City', 'Visits'].map(label => (
                      <th className='px-4 py-2 font-medium' key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visits.map((count, i) => (
                    <tr key={count} className='border-t border-subtle'>
                      <td className='px-4 py-3'>
                        {listeners[i % listeners.length]} {i + 1}
                      </td>
                      <td className='px-4 py-3 text-secondary-token'>
                        {cities[i % cities.length]}
                      </td>
                      <td className='px-4 py-3 tabular-nums'>{count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AppShellContentPanel>
        }
        rightPanel={
          <EntitySidebarShell
            ariaLabel='Listener details'
            title='Listener details'
            isOpen={details}
            onClose={() => setDetails(false)}
            width={320}
          >
            <p className='text-sm font-medium'>Ari Lake 1</p>
            <p className='text-xs text-secondary-token'>Lisbon · 80 visits</p>
          </EntitySidebarShell>
        }
      />
    </SidebarProvider>
  );
}

export const WindowGeometry: Story = {
  render: () => withDashboardShell(<WindowFixture />),
};

import { BriefcaseBusiness, House, Inbox, Users } from 'lucide-react';
import '@/app/globals.css';
import '@/styles/system-b-app.css';
import '@/components/organisms/UnifiedSidebar.css';
import { Button, PlainButton, TooltipProvider } from '@jovie/ui';
import { createRoot } from 'react-dom/client';
import { Logo } from '@/components/atoms/Logo';
import { SidebarCollapseButton } from '@/components/molecules/sidebar-collapse-button';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { DesktopUpdateControl } from '@/components/organisms/desktop-update/DesktopUpdateControl';
import { SidebarProvider } from '@/components/organisms/sidebar/context';
import { SidebarMenuButton } from '@/components/organisms/sidebar/menu';
import { Sidebar } from '@/components/organisms/sidebar/sidebar';
import { getFooterAccountTriggerProps } from '@/components/organisms/user-button/UserButtonLoading';
import { RuntimeUpdateProvider } from '@/components/shell/RuntimeUpdateProvider';

const mac = document.documentElement.dataset.desktopRuntime === 'electron';
const noop = () => {};
createRoot(document.body).render(
  <TooltipProvider>
    {mac && (
      <div
        data-window-buttons
        aria-hidden='true'
        style={{
          position: 'fixed',
          left: 'var(--electron-traffic-light-x)',
          top: 'var(--electron-traffic-light-y)',
          display: 'flex',
          gap: 'var(--electron-traffic-light-clearance)',
          zIndex: 1000,
        }}
      >
        {['red', 'orange', 'green'].map(background => (
          <span
            key={background}
            style={{
              background,
              borderRadius: '50%',
              width: 'var(--electron-traffic-light-control-size)',
              height: 'var(--electron-traffic-light-control-size)',
            }}
          />
        ))}
      </div>
    )}
    <RuntimeUpdateProvider>
      <SidebarProvider>
        <AppShellFrame
          sidebar={
            <Sidebar collapsible='offcanvas' data-pen-sidebar>
              <nav className='flex-1 pt-4'>
                {Object.entries({
                  Home: House,
                  Opportunities: Inbox,
                  Work: BriefcaseBusiness,
                  People: Users,
                }).map(([label, Glyph]) => (
                  <SidebarMenuButton key={label} isActive={label === 'People'}>
                    <Glyph />
                    <span data-rail-label>{label}</span>
                  </SidebarMenuButton>
                ))}
              </nav>
              {mac && (
                <DesktopUpdateControl
                  state={{ kind: 'ready', version: '1.0.0' }}
                  onDownload={noop}
                  onRetry={noop}
                  onRestart={noop}
                />
              )}
              <PlainButton
                {...getFooterAccountTriggerProps({
                  displayName: 'Lumen Finch',
                  dockStatus: undefined,
                  footerStatus: { mark: <Logo variant='word' size='xs' /> },
                })}
              />
            </Sidebar>
          }
          header={
            <div data-top-spacing-owner='shell-header'>
              <div className='flex items-center gap-2 px-4'>
                {!mac && (
                  <SidebarCollapseButton
                    previewTrigger={location.search === '?peek'}
                  />
                )}
                <strong>People</strong>
              </div>
            </div>
          }
          main={<h2 className='p-4'>Customers</h2>}
          rightPanel={
            location.search !== '?closed' && (
              <div
                data-rail-phase='open'
                className='flex h-full w-80 flex-col justify-between rounded-xl bg-surface-1 p-4'
              >
                <strong>Lumen Finch</strong>
                <Button>Save changes</Button>
              </div>
            )
          }
        />
      </SidebarProvider>
    </RuntimeUpdateProvider>
  </TooltipProvider>
);

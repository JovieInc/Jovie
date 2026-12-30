import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ProfileDrawerShell } from '@/components/features/profile/ProfileDrawerShell';
import type { ProfileSurfacePresentation } from '@/features/profile/contracts';

vi.mock('vaul', () => {
  const Pass = ({ children }: { readonly children: ReactNode }) => children;
  return {
    Drawer: {
      Root: (props: {
        readonly children: ReactNode;
        readonly open?: boolean;
      }) => (props.open === false ? null : props.children),
      Portal: Pass,
      Overlay: (props: Record<string, unknown>) => <div {...props} />,
      Content: (props: Record<string, unknown>) => (
        <div role='dialog' aria-modal='true' tabIndex={-1} {...props} />
      ),
      Title: Pass,
      Description: Pass,
    },
  };
});

describe('ProfileDrawerShell opener restore', () => {
  it('restores opener focus after a presentation swap while open', async () => {
    const user = userEvent.setup({ delay: null });
    function Harness({
      presentation,
    }: {
      readonly presentation: ProfileSurfacePresentation;
    }) {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type='button' onClick={() => setOpen(true)}>
            Open menu
          </button>
          <ProfileDrawerShell
            open={open}
            onOpenChange={setOpen}
            title='Menu'
            presentation={presentation}
            dataTestId='profile-menu-drawer'
          >
            <button type='button'>Share Profile</button>
          </ProfileDrawerShell>
        </div>
      );
    }
    const { rerender } = render(<Harness presentation='embedded' />);
    const opener = screen.getByRole('button', { name: 'Open menu' });
    opener.focus();
    await user.click(opener);
    rerender(<Harness presentation='modal' />);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

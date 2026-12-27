import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ShellNotFound from '@/app/app/(shell)/not-found';
import AppNotFound from '@/app/app/not-found';

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  })
);

vi.mock('next/navigation', () => ({ notFound }));
vi.mock('@/lib/availability/server', () => ({ requireDoor: vi.fn() }));

const { default: MissingAppPage } = await import(
  '@/app/app/(shell)/[...missing]/page'
);

describe('app not found', () => {
  it.each([
    ['inside the shell', ShellNotFound],
    ['outside the shell', AppNotFound],
  ])(
    'says what happened and offers one way back, %s',
    async (_label, NotFound) => {
      render(<NotFound />);

      expect(
        await screen.findByRole('heading', { name: "We can't find that page." })
      ).toBeInTheDocument();
      const links = screen.getAllByRole('link');
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAccessibleName('Go Home');
      expect(links[0]).toHaveAttribute('href', '/app');
    }
  );

  it('keeps unknown app addresses in the app instead of the public 404', async () => {
    await expect(MissingAppPage()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledOnce();
  });
});

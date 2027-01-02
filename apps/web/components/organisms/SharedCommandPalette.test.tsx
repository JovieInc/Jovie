import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NavCommand } from '@/lib/commands/registry';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  buildRegistrySections,
  filterAdditionalSections,
  InlinePalette,
  PaletteList,
  type PaletteSection,
} from './SharedCommandPalette';

const navSection: PaletteSection = {
  id: 'go-to',
  label: 'Go To',
  items: [
    {
      kind: 'nav',
      nav: {
        kind: 'nav',
        id: 'library',
        label: 'Library',
        description: 'Manage releases, images, and merch.',
        iconName: 'Music',
        surfaces: ['cmdk'],
        href: '/app/library',
      },
    },
  ],
};

const partialSection: PaletteSection = {
  id: 'releases',
  label: 'Releases',
  items: [
    {
      kind: 'entity',
      entity: { kind: 'release', id: 'release-untitled', label: 'Untitled' },
    },
  ],
};

function renderPalette(
  sections: readonly PaletteSection[],
  overrides: Partial<React.ComponentProps<typeof InlinePalette>> = {}
) {
  return render(
    <InlinePalette
      sections={sections}
      selectedIndex={0}
      setSelectedIndex={() => undefined}
      onCommit={() => undefined}
      variant='inline'
      {...overrides}
    />
  );
}

describe('SharedCommandPalette InlinePalette', () => {
  it('separates command groups with space only', () => {
    render(
      <PaletteList
        sections={[navSection, partialSection]}
        selectedIndex={0}
        setSelectedIndex={vi.fn()}
        commitIndex={vi.fn()}
        emptyHint={null}
        variant='cmdk'
      />
    );
    const second = screen
      .getByText('Releases')
      .closest('[data-palette-section]');
    expect(second).toHaveClass('mt-2');
    expect(second).not.toHaveClass('border-t');
  });

  it('omits the option when the search status supplies the feedback', () => {
    render(
      <PaletteList
        sections={[]}
        selectedIndex={0}
        setSelectedIndex={vi.fn()}
        commitIndex={vi.fn()}
        emptyHint={null}
        variant='cmdk'
      />
    );
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('lists suggestions in a labelled listbox and commits the pressed row', async () => {
    const onCommit = vi.fn();
    const setSelectedIndex = vi.fn();
    const onActiveRowChange = vi.fn();
    const { container } = renderPalette([navSection, partialSection], {
      onCommit,
      setSelectedIndex,
      onActiveRowChange,
      listIdProp: 'slash-list',
    });

    const listbox = screen.getByRole('listbox', {
      name: 'Slash Command Suggestions',
    });
    expect(listbox).toHaveAttribute('id', 'slash-list');
    const [library, untitled] = screen.getAllByRole('option');
    expect(library).toHaveAttribute('aria-selected', 'true');
    expect(onActiveRowChange).toHaveBeenLastCalledWith('slash-list-row-0');

    fireEvent.mouseEnter(untitled!);
    expect(setSelectedIndex).toHaveBeenCalledWith(1);
    fireEvent.mouseDown(untitled!);
    expect(onCommit).toHaveBeenCalledWith(partialSection.items[0]);
    await expectNoA11yViolations(container);
  });

  it('shows the empty hint as a disabled option and stays axe-clean', async () => {
    const onActiveRowChange = vi.fn();
    const { container } = renderPalette([], {
      emptyHint: 'No matching commands',
      onActiveRowChange,
    });

    const empty = screen.getByRole('option', { name: 'No matching commands' });
    expect(empty).toHaveAttribute('aria-disabled', 'true');
    expect(onActiveRowChange).toHaveBeenLastCalledWith(null);
    await expectNoA11yViolations(container);
  });

  it('clamps the active descendant when the list shrinks below the selection', async () => {
    const onActiveRowChange = vi.fn();
    const { container } = renderPalette([partialSection], {
      selectedIndex: 5,
      onActiveRowChange,
      listIdProp: 'slash-list',
    });

    expect(screen.getByRole('option', { name: /Untitled/ })).toHaveAttribute(
      'id',
      'slash-list-row-0'
    );
    expect(onActiveRowChange).toHaveBeenLastCalledWith('slash-list-row-0');
    await expectNoA11yViolations(container);
  });

  it('keeps every row of a long section reachable and axe-clean', async () => {
    const longSection: PaletteSection = {
      id: 'releases',
      label: 'Releases From Every Profile You Manage',
      items: Array.from({ length: 12 }, (_, index) => ({
        kind: 'entity' as const,
        entity: {
          kind: 'release' as const,
          id: `release-${index + 1}`,
          label: `Midnight City (Extended Club Mix) ${index + 1}`,
        },
      })),
    };
    const { container } = renderPalette([longSection], { variant: 'rail' });

    expect(screen.getAllByRole('option')).toHaveLength(12);
    expect(screen.getByTestId('shared-command-palette')).toHaveClass(
      'h-full',
      'min-h-0'
    );
    await expectNoA11yViolations(container);
  });

  it('renders right-to-left labels without losing listbox semantics', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <InlinePalette
          sections={[
            {
              ...navSection,
              label: 'انتقال إلى',
              items: [
                {
                  kind: 'nav',
                  nav: {
                    kind: 'nav',
                    id: 'library-rtl',
                    label: 'المكتبة',
                    description: 'إدارة الإصدارات',
                    iconName: 'Music',
                    surfaces: ['cmdk'],
                    href: '/app/library',
                  },
                },
              ],
            },
          ]}
          selectedIndex={0}
          setSelectedIndex={() => undefined}
          onCommit={() => undefined}
          variant='inline'
        />
      </div>
    );

    expect(screen.getByText('انتقال إلى')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /المكتبة/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expectNoA11yViolations(container);
  });

  it('draws inline section labels in the quiet token without forced uppercase', () => {
    renderPalette([navSection]);

    const label = screen.getByText('Go To');
    expect(label).toHaveClass('text-tertiary-token');
    expect(label.className).not.toMatch(/uppercase|tracking-\[/);
  });

  it('sizes cmdk rows for stacked title and description on narrow widths', () => {
    render(
      <PaletteList
        sections={[navSection]}
        selectedIndex={0}
        setSelectedIndex={() => undefined}
        commitIndex={() => undefined}
        emptyHint={null}
        variant='cmdk'
      />
    );
    expect(screen.getByRole('option', { name: /Library/ })).toHaveClass(
      'h-auto',
      'sm:h-8'
    );
  });
});

describe('buildRegistrySections', () => {
  const audienceNav: NavCommand = {
    kind: 'nav',
    id: 'go-audience',
    label: 'Audience',
    description: 'Open your audience.',
    iconName: 'Users',
    surfaces: ['cmdk'],
    href: '/app/contacts?tab=audience',
    searchKeywords: ['Contacts'],
  };

  it('matches nav search keywords without changing the visible label', () => {
    const sections = buildRegistrySections(
      'Contacts',
      [],
      [audienceNav],
      [],
      []
    );
    expect(sections[0]?.items[0]).toMatchObject({
      kind: 'nav',
      nav: { label: 'Audience', id: 'go-audience' },
    });
    expect(
      buildRegistrySections('Contacts', [], [audienceNav], [], [])
    ).toHaveLength(1);
    expect(
      buildRegistrySections('Contactsy', [], [audienceNav], [], [])
    ).toEqual([]);
  });

  it('filters additional nav sections via search keywords', () => {
    const sections = filterAdditionalSections('contacts', [
      {
        id: 'extra-nav',
        label: 'Also',
        items: [{ kind: 'nav', nav: audienceNav }],
      },
    ]);
    expect(sections[0]?.items).toHaveLength(1);
    expect(
      filterAdditionalSections('audience', [
        {
          id: 'extra-nav',
          label: 'Also',
          items: [{ kind: 'nav', nav: audienceNav }],
        },
      ])
    ).toHaveLength(1);
    expect(
      filterAdditionalSections('zzzz', [
        {
          id: 'extra-nav',
          label: 'Also',
          items: [{ kind: 'nav', nav: audienceNav }],
        },
      ])
    ).toEqual([]);
  });
});

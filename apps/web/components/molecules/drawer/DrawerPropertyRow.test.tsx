import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { segmentedAccessibleName } from '@/tests/utils/accessible-name';
import { expectTertiaryNotQuaternary } from '@/tests/utils/muted-text-token';
import { DrawerPropertyRow } from './DrawerPropertyRow';

describe('DrawerPropertyRow', () => {
  it('keeps read-only properties non-interactive and supports an explicit action mode', () => {
    const onClick = vi.fn();

    const { rerender } = render(
      <DrawerPropertyRow label='Status' value='Ready' />
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Status')).toBeInTheDocument();
    expect(screen.getByText('Ready')).toBeInTheDocument();

    rerender(
      <DrawerPropertyRow
        label='Status'
        value='Ready'
        interactive
        labelWidth={120}
        align='start'
        size='sm'
        onClick={onClick}
      />
    );

    const property = screen.getByRole('button', {
      name: segmentedAccessibleName('Status', 'Ready'),
    });
    expect(property).toHaveStyle({
      gridTemplateColumns: '120px minmax(0, 1fr)',
    });
    fireEvent.click(property);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('adds no horizontal inset so rows share the drawer content edge', () => {
    const { container } = render(
      <DrawerPropertyRow label='Type' value='Single' />
    );
    expect(container.firstElementChild?.className).toContain('px-0');
  });

  it.each([null, undefined, '', '  ', false, true])(
    'omits the entire row when its value is %p',
    value => {
      const { container } = render(
        <DrawerPropertyRow label='Links' value={value} />
      );
      expect(container).toBeEmptyDOMElement();
    }
  );

  it('preserves measured zero and deliberate placeholders', () => {
    render(
      <>
        <DrawerPropertyRow label='Blockers' value={0} />
        <DrawerPropertyRow label='Owner' value='—' />
      </>
    );
    expect(screen.getByText('0')).toBeVisible();
    expect(screen.getByText('—')).toBeVisible();
  });
});

describe('DrawerPropertyRow definition list semantics (JOV-8873)', () => {
  it('renders dt/dd pairs only when definitionList is set', () => {
    const { rerender } = render(
      <dl>
        <DrawerPropertyRow
          label='Status'
          value='Ready'
          labelClassName='text-xs'
          definitionList
        />
      </dl>
    );
    expect(screen.getByText('Status').tagName).toBe('DT');
    expect(screen.getByText('Status')).toHaveClass('text-xs');
    expect(screen.getByText('Ready').tagName).toBe('DD');

    rerender(<DrawerPropertyRow label='Status' value='Ready' />);
    expect(screen.getByText('Status').tagName).toBe('SPAN');
    expect(screen.getByText('Ready').tagName).toBe('SPAN');
  });
});

describe('DrawerPropertyRow muted text token', () => {
  it('renders muted text with text-tertiary-token and no quaternary text class', () => {
    render(<DrawerPropertyRow label='Status' value='Ready' />);
    expectTertiaryNotQuaternary();
  });
});

describe('DrawerPropertyRow states', () => {
  it.each([
    ['empty', 'Hometown', '—', 'ltr'],
    ['partial', 'Spotify', 'Connected', 'ltr'],
    [
      'long content',
      'Location',
      'Llanfairpwllgwyngyll, Isle of Anglesey, Wales, United Kingdom',
      'ltr',
    ],
    ['right-to-left', 'الموقع', 'بيروت، لبنان', 'rtl'],
  ])(
    'renders the %s state accessibly and keeps the value whole',
    async (_state, label, value, dir) => {
      const { container } = render(
        <div dir={dir} className='w-64'>
          <DrawerPropertyRow
            label={label}
            value={value}
            valueClassName='truncate'
          />
        </div>
      );
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText(value)).toHaveClass('truncate');
      await expectNoA11yViolations(container);
    }
  );

  it('stays accessible as an interactive row', async () => {
    const { container } = render(
      <DrawerPropertyRow
        label='Status'
        value='Ready'
        interactive
        onClick={vi.fn()}
      />
    );
    await expectNoA11yViolations(container);
  });
});

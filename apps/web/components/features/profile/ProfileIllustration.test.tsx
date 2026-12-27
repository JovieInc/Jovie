import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileExampleLink, ProfileIllustration } from './ProfileIllustration';

describe('ProfileExampleLink', () => {
  it.each([
    'Ivo Lindqvist',
    'Ivo Lindqvist & the Midnight Orchestra live in Stockholm',
    'تسجيل مباشر من الحفل الموسيقي في ستوكهولم',
  ])('keeps %s readable without a dummy link', async name => {
    const { container } = render(
      <ProfileIllustration value>
        <ProfileExampleLink className='truncate' href='/artist'>
          {name}
        </ProfileExampleLink>
      </ProfileIllustration>
    );
    expect(screen.getByText(name)).toHaveClass('truncate');
    expect(screen.queryByRole('link')).toBeNull();
    await expectNoA11yViolations(container);
  });
  it('preserves the destination on real profiles', async () => {
    const { container } = render(
      <ProfileExampleLink href='/tim'>Tim</ProfileExampleLink>
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', '/tim');
    await expectNoA11yViolations(container);
  });
});

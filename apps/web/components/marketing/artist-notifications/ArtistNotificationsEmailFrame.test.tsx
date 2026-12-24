import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistNotificationsEmailFrame } from './ArtistNotificationsEmailFrame';

describe('ArtistNotificationsEmailFrame', () => {
  it('names the picture and keeps the email out of the tab order', async () => {
    const { container } = render(
      <ArtistNotificationsEmailFrame
        html='<a href="https://jov.ie">Listen</a>'
        label='The release email'
      />
    );
    expect(
      screen.getByRole('img', { name: 'The release email' })
    ).toBeInTheDocument();
    const frame = container.querySelector('iframe');
    expect(frame?.closest('[inert]')).not.toBeNull();
    expect(frame?.getAttribute('sandbox')).not.toContain('allow-scripts');
    await expectNoA11yViolations(container);
  });
});

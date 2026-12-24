import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistNotificationsEmailFrame } from './ArtistNotificationsEmailFrame';

describe('ArtistNotificationsEmailFrame', () => {
  it('names the picture and keeps the email out of the tab order', async () => {
    const { container } = render(
      <ArtistNotificationsEmailFrame
        html='<body style="margin: 0"><a href="https://jov.ie">Listen</a><script>document.title = "ran"</script></body>'
        label='The release email'
      />
    );
    expect(
      screen.getByRole('img', { name: 'The release email' })
    ).toBeInTheDocument();
    const host = container.querySelector('.an-email__frame');
    expect(host?.closest('[inert]')).not.toBeNull();
    await waitFor(() =>
      expect(host?.shadowRoot?.querySelector('a')).toHaveTextContent('Listen')
    );
    expect(host?.shadowRoot?.querySelector('script')).toBeNull();
    expect(document.title).not.toBe('ran');
    await expectNoA11yViolations(container);
  });

  it('uses no sandboxed frame, which logs an error under accessibility checks', () => {
    const { container } = render(
      <ArtistNotificationsEmailFrame html='<p>Hi</p>' label='The email' />
    );
    expect(container.querySelector('iframe')).toBeNull();
  });
});

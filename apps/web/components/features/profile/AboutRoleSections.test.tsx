import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { AboutRoleSections } from './AboutRoleSections';
import {
  ABOUT_ROLE_STORY_CONTACT_HREF,
  ABOUT_ROLE_STORY_CONTENT,
} from './about-role-story-fixture';

describe('AboutRoleSections', () => {
  it.each([
    'author',
    'model',
    'actor',
    'athlete',
    'founder',
    'longContent',
  ] as const)('renders the %s state accessibly', async key => {
    const { container } = render(
      <AboutRoleSections
        content={ABOUT_ROLE_STORY_CONTENT[key]}
        contactHref={ABOUT_ROLE_STORY_CONTACT_HREF}
      />
    );
    expect(screen.getByTestId('profile-about-lead')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('keeps Details and Contact in the shared order after Lead', () => {
    render(
      <AboutRoleSections
        content={ABOUT_ROLE_STORY_CONTENT.author}
        contactHref={ABOUT_ROLE_STORY_CONTACT_HREF}
      />
    );
    const lead = screen.getByTestId('profile-about-lead');
    const details = screen.getByTestId('profile-about-details');
    const contacts = screen.getByTestId('profile-about-role-contacts');
    expect(
      lead.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      details.compareDocumentPosition(contacts) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute(
      'href',
      ABOUT_ROLE_STORY_CONTACT_HREF
    );
  });

  it('opens the reel in a new tab with a Watch label', () => {
    render(
      <AboutRoleSections
        content={ABOUT_ROLE_STORY_CONTENT.actor}
        contactHref={null}
      />
    );
    const watch = screen.getByRole('link', { name: 'Watch' });
    expect(watch).toHaveAttribute('href', 'https://example.com/reel');
    expect(watch).toHaveAttribute('target', '_blank');
    expect(watch).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: /^play$/i })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Contact' })).toBeNull();
  });

  it('renders the athlete best as a number with no chart', () => {
    const { container } = render(
      <AboutRoleSections
        content={ABOUT_ROLE_STORY_CONTENT.athlete}
        contactHref={null}
      />
    );
    expect(screen.getByTestId('profile-about-lead')).toHaveAttribute(
      'data-shape',
      'number'
    );
    expect(container.querySelector('svg')).toBeNull();
  });

  it('renders nothing for empty content', async () => {
    const { container } = render(
      <AboutRoleSections
        content={{ role: 'model', lead: null, details: [], contacts: [] }}
        contactHref={null}
      />
    );
    expect(container).toBeEmptyDOMElement();
    await expectNoA11yViolations(container);
  });

  it('omits row actions when the profile has no contact route', async () => {
    const { container } = render(
      <AboutRoleSections
        content={ABOUT_ROLE_STORY_CONTENT.model}
        contactHref={null}
      />
    );
    expect(screen.queryByRole('link', { name: 'Book' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('moves keyboard focus through each Book row action in order', async () => {
    const user = userEvent.setup();
    render(
      <AboutRoleSections
        content={ABOUT_ROLE_STORY_CONTENT.model}
        contactHref={ABOUT_ROLE_STORY_CONTACT_HREF}
      />
    );
    const bookLinks = screen.getAllByRole('link', { name: 'Book' });
    expect(bookLinks).toHaveLength(3);
    for (const link of bookLinks) {
      await user.tab();
      expect(link).toHaveFocus();
      expect(link).toHaveAttribute('href', ABOUT_ROLE_STORY_CONTACT_HREF);
    }
  });
});

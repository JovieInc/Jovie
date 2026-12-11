import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { commandsForSurface } from './registry';

describe('Profile (presence) command discovery', () => {
  it('offers the supported workspace without a rollout prerequisite', () => {
    const identity = commandsForSurface('cmdk').find(
      command => command.kind === 'nav' && command.id === 'go-presence'
    );
    expect(identity).toMatchObject({ kind: 'nav', href: APP_ROUTES.PRESENCE });
    expect(identity).not.toHaveProperty('requiredFlag');
  });

  it('lists only the canonical Profile destination in Go To', () => {
    const navigation = commandsForSurface('cmdk').filter(
      command => command.kind === 'nav'
    );
    expect(navigation.filter(command => command.label === 'Profile')).toEqual([
      expect.objectContaining({ id: 'go-presence', href: APP_ROUTES.PRESENCE }),
    ]);
    expect(navigation.map(command => command.href)).not.toContain(
      APP_ROUTES.CHAT_PROFILE_PANEL
    );
  });

  it('keeps registered labels unique within each Cmd+K group', () => {
    const commands = commandsForSurface('cmdk', {
      youtubeWorkspaceNav: true,
      jovieWorkNav: true,
    });
    for (const group of ['nav', 'skill'] as const) {
      const labels = commands
        .filter(command => command.kind === group)
        .map(command =>
          command.label.trim().replace(/\s+/g, ' ').toLowerCase()
        );
      expect(
        labels.filter((label, index) => labels.indexOf(label) < index),
        group
      ).toEqual([]);
    }
  });
});

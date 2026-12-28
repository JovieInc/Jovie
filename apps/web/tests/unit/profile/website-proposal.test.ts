import { describe, expect, it } from 'vitest';
import { classifyIntent } from '@/lib/intent-detection';
import { websiteProposal } from '@/lib/intent-detection/handlers/link-add';

describe('website confirmation in chat', () => {
  it('offers a review card, not a save receipt, to a manager using the selected artist login', () => {
    const intent = classifyIntent('Add my shop https://boutique.example/été');
    const proposal = websiteProposal(intent, 'page-2', 'turn-5');
    expect(proposal).toMatchObject({
      toolName: 'proposeSocialLink',
      uiHint: 'artifact',
      output: {
        platform: { id: 'website' },
        normalizedUrl: 'https://boutique.example/%C3%A9t%C3%A9',
        originalUrl: 'https://boutique.example/été',
      },
    });
    expect(proposal?.output).not.toHaveProperty('receipt');
    expect(websiteProposal(intent, null, 'turn-5')).toBeNull();
  });

  it.each(['Add http://shop.example', 'Remove my website', 'Add my Instagram'])(
    'keeps %s out of the website save flow',
    message => {
      expect(
        websiteProposal(classifyIntent(message), 'page-2', 'turn-6')
      ).toBeNull();
    }
  );
});

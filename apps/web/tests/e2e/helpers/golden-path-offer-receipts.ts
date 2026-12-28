/**
 * Pressing the pay button records one accept. Only Not Now retires the offer,
 * so the automatic screen still opens for an artist whose purchase was undone.
 */
export function expectedOfferReceipts(purchased: boolean) {
  const firstLook = [
    { name: 'onboarding_upgrade_offer_seen' },
    ...(purchased ? [{ name: 'onboarding_upgrade_offer_accepted' }] : []),
  ];
  return {
    firstLook,
    afterNotNow: [...firstLook, { name: 'onboarding_upgrade_offer_dismissed' }],
  };
}

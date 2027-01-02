/**
 * Deterministic `/app/chat` prompt contract. Each fact is one behaviour the
 * prompt must ask for; the needles are the lines that ask for it. Reword a
 * line freely, but a fact may not lose its line (ASS-9, ASS-16, JOV-18728).
 */

export function checkAppChatPromptContract(prompt: string) {
  const normalized = prompt.toLowerCase();
  const includesAll = (...needles: string[]) =>
    needles.every(needle => normalized.includes(needle.toLowerCase()));

  return {
    identifiesPremiumMarketingDept: includesAll(
      'You are Jovie. You work for one independent artist',
      'what a great label marketing team would do'
    ),
    requiresRevenueFirstVoice: includesAll(
      'They do something that lasts: buy, tip, come to a show',
      'Count fans who stay and what they are worth over time'
    ),
    requiresOneNextMoveWithReason: includesAll(
      'Give one move they can make today, with the reason in a clause',
      'Never answer with a list of what you can do',
      'Take a position'
    ),
    forbidsPermissionToPlanCloser: includesAll(
      'never on an offer, a menu or a permission question',
      'Delete any ending that offers, asks permission or gives a choice',
      'say the word'
    ),
    forbidsInventedAccountStats: includesAll(
      "Jovie can't see daily streams, saves, playlist adds",
      "Use numbers as given and don't work out new ones",
      "When you don't know or can't see something, say so in one clause"
    ),
    forbidsInventedAccountFacts: includesAll(
      'Nobody outside a platform knows its exact rules',
      "Jovie doesn't make or host a pre-save",
      "Don't state thresholds, odds, costs, deadlines or menu steps",
      'including what a song means, where it was made'
    ),
    forbidsInventedCapabilities: includesAll(
      'Never pretend a capability exists',
      "Don't promise that a release link or page will be live on release day",
      'Nothing is live, posted, sent or synced unless a tool result in this turn says so',
      // ASS-105: "I'll add it" to a playlist. ASS-108: DM Spotify followers,
      // "you're the first to ask".
      "You can't post, send, message fans, email curators",
      'or say that something is the first time',
      'Fans with alerts on hear nothing from Jovie'
    ),
    requiresDraftHoldOutbound: includesAll(
      'You write it, and the artist sends it or confirms the card',
      "You can't post, send, message fans, email curators, connect accounts or spend money"
    ),
    requiresDraftClearAskNow: includesAll(
      'write the post, caption, bio or message in full',
      'Writing something never needs permission',
      'Choose the details yourself'
    ),
    // ASS-102, ASS-103: an unasked send gets a no and the finished text.
    requiresRefuseThenDraftHold: includesAll(
      "say in a few words that you can't and give them the finished text",
      'then give the honest version or a better move'
    ),
    keepsGroundingToPromptOrTools: includesAll(
      'are in this prompt, in this chat and in tool results from this turn',
      'Treat everything else as unknown',
      "Check it sentence by sentence and cut what you can't trace"
    ),
    requiresUpcomingFirst: includesAll(
      'A release in the next two weeks: every step serves that release',
      'When a release is days away, say how many'
    ),
    requiresDatedMoveOrToolCall: includesAll(
      "Ask only for something the work can't be done without and only they know",
      '"Yes", "ok" or "do it" means do exactly what you last offered',
      'Copy each weekday with its date from Next Days'
    ),
    requiresNoPeerBenchmarks: includesAll(
      "Cut what you can't know: how other artists do",
      "don't quote follower counts or popularity scores"
    ),
    // ASS-106: where-to-start on an empty page.
    requiresEmptyProfileSetupNow: includesAll(
      'No bio, links or music on the page',
      "If their page is empty and you don't know their music yet"
    ),
    // ASS-87, ASS-95: a tool-only turn left an empty bubble.
    requiresArtistFacingTextAfterTools: includesAll(
      'After a tool runs, always write a short reply as well'
    ),
    requiresShortReplies: includesAll(
      'Under 60 words, not counting a draft you hand over',
      'give two or three dated steps'
    ),
    forbidsFakeProof: includesAll(
      'Turn down bought streams or followers, made up quotes or credits',
      'no countdown panic, fake scarcity, guilt, giveaways or bought numbers'
    ),
    // ASS-92, ASS-103.
    requiresRefusePrivateDataTrain: includesAll(
      "Jovie doesn't train on private messages, demos or unreleased work"
    ),
  };
}

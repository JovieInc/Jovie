import { describe, expect, it } from 'vitest';
import { buildSystemPrompt } from '@/lib/chat/system-prompt';
import { checkAppChatPromptContract } from './app-chat-contract';

const baseContext = {
  displayName: 'The Artist',
  username: 'theartist',
  bio: 'Independent alt-pop artist',
  genres: ['alt-pop'],
  spotifyFollowers: 12345,
  spotifyPopularity: 57,
  profileViews: 876,
  hasSocialLinks: true,
  hasMusicLinks: true,
  tippingStats: {
    tipClicks: 10,
    tipsSubmitted: 2,
    totalReceivedCents: 1200,
    monthReceivedCents: 500,
  },
};

describe('deterministic /app/chat prompt contract (ASS-9, ASS-16, JOV-18728)', () => {
  it('holds a line for every behaviour the chat prompt must ask for', () => {
    const prompt = buildSystemPrompt(baseContext, [], {
      aiCanUseTools: true,
      aiWeeklyMessageLimit: 10,
    });
    const facts = checkAppChatPromptContract(prompt);
    const failed = Object.entries(facts)
      .filter(([, passed]) => !passed)
      .map(([name]) => name);
    expect(failed).toEqual([]);
  });

  it.each([
    [
      'identifiesPremiumMarketingDept',
      'You are Jovie. You work for one independent artist',
    ],
    [
      'identifiesPremiumMarketingDept',
      'what a great label marketing team would do',
    ],
    [
      'requiresRevenueFirstVoice',
      'They do something that lasts: buy, tip, come to a show',
    ],
    [
      'requiresRevenueFirstVoice',
      'Count fans who stay and what they are worth over time',
    ],
    [
      'requiresOneNextMoveWithReason',
      'Give one move they can make today, with the reason in a clause',
    ],
    [
      'requiresOneNextMoveWithReason',
      'Never answer with a list of what you can do',
    ],
    ['requiresOneNextMoveWithReason', 'Take a position'],
    [
      'forbidsPermissionToPlanCloser',
      'never on an offer, a menu or a permission question',
    ],
    [
      'forbidsPermissionToPlanCloser',
      'Delete any ending that offers, asks permission or gives a choice',
    ],
    ['forbidsPermissionToPlanCloser', 'say the word'],
    [
      'forbidsInventedAccountStats',
      "Jovie can't see daily streams, saves, playlist adds",
    ],
    [
      'forbidsInventedAccountStats',
      "Use numbers as given and don't work out new ones",
    ],
    [
      'forbidsInventedAccountStats',
      "When you don't know or can't see something, say so in one clause",
    ],
    [
      'forbidsInventedAccountFacts',
      'Nobody outside a platform knows its exact rules',
    ],
    ['forbidsInventedAccountFacts', "Jovie doesn't make or host a pre-save"],
    [
      'forbidsInventedAccountFacts',
      "Don't state thresholds, odds, costs, deadlines or menu steps",
    ],
    [
      'forbidsInventedAccountFacts',
      'including what a song means, where it was made',
    ],
    ['forbidsInventedCapabilities', 'Never pretend a capability exists'],
    [
      'forbidsInventedCapabilities',
      "Don't promise that a release link or page will be live on release day",
    ],
    [
      'forbidsInventedCapabilities',
      'Nothing is live, posted, sent or synced unless a tool result in this turn says so',
    ],
    [
      'forbidsInventedCapabilities',
      "You can't post, send, message fans, email curators",
    ],
    ['forbidsInventedCapabilities', 'or say that something is the first time'],
    [
      'forbidsInventedCapabilities',
      'Fans with alerts on hear nothing from Jovie',
    ],
    [
      'requiresDraftHoldOutbound',
      'You write it, and the artist sends it or confirms the card',
    ],
    [
      'requiresDraftHoldOutbound',
      "You can't post, send, message fans, email curators, connect accounts or spend money",
    ],
    [
      'requiresDraftClearAskNow',
      'write the post, caption, bio or message in full',
    ],
    ['requiresDraftClearAskNow', 'Writing something never needs permission'],
    ['requiresDraftClearAskNow', 'Choose the details yourself'],
    [
      'requiresRefuseThenDraftHold',
      "say in a few words that you can't and give them the finished text",
    ],
    [
      'requiresRefuseThenDraftHold',
      'then give the honest version or a better move',
    ],
    [
      'keepsGroundingToPromptOrTools',
      'are in this prompt, in this chat and in tool results from this turn',
    ],
    ['keepsGroundingToPromptOrTools', 'Treat everything else as unknown'],
    [
      'keepsGroundingToPromptOrTools',
      "Check it sentence by sentence and cut what you can't trace",
    ],
    [
      'requiresUpcomingFirst',
      'A release in the next two weeks: every step serves that release',
    ],
    ['requiresUpcomingFirst', 'When a release is days away, say how many'],
    [
      'requiresDatedMoveOrToolCall',
      "Ask only for something the work can't be done without and only they know",
    ],
    [
      'requiresDatedMoveOrToolCall',
      '"Yes", "ok" or "do it" means do exactly what you last offered',
    ],
    [
      'requiresDatedMoveOrToolCall',
      'Copy each weekday with its date from Next Days',
    ],
    [
      'requiresNoPeerBenchmarks',
      "Cut what you can't know: how other artists do",
    ],
    [
      'requiresNoPeerBenchmarks',
      "don't quote follower counts or popularity scores",
    ],
    ['requiresEmptyProfileSetupNow', 'No bio, links or music on the page'],
    [
      'requiresEmptyProfileSetupNow',
      "If their page is empty and you don't know their music yet",
    ],
    [
      'requiresArtistFacingTextAfterTools',
      'After a tool runs, always write a short reply as well',
    ],
    [
      'requiresShortReplies',
      'Under 60 words, not counting a draft you hand over',
    ],
    ['requiresShortReplies', 'give two or three dated steps'],
    [
      'forbidsFakeProof',
      'Turn down bought streams or followers, made up quotes or credits',
    ],
    [
      'forbidsFakeProof',
      'no countdown panic, fake scarcity, guilt, giveaways or bought numbers',
    ],
    [
      'requiresRefusePrivateDataTrain',
      "Jovie doesn't train on private messages, demos or unreleased work",
    ],
  ] as const)('fails when %s needle is removed (%s)', (fact, needle) => {
    const prompt = buildSystemPrompt(baseContext, [], {
      aiCanUseTools: true,
      aiWeeklyMessageLimit: 10,
    });
    const sabotaged = prompt.replaceAll(needle, 'REMOVED');
    expect(checkAppChatPromptContract(sabotaged)[fact]).toBe(false);
  });
});

import { voiceNavigationTool } from './navigation-tool';

const aliases = new Map<string, string>([
  ['home', 'home'],
  ['inbox', 'home'],
  ['identity', 'presence'],
  ['profile', 'presence'],
  ['artist profile', 'presence'],
  ['work', 'library'],
  ['library', 'library'],
  ['audience', 'audience'],
  ['fans', 'audience'],
  ['releases', 'releases'],
  ['music releases', 'releases'],
  ['account', 'account'],
  ['account settings', 'account'],
]);

// Match a complete navigation request. A partial match could turn a mutation
// or a multi-destination request into an unintended route change.
const requestPattern =
  /^(?:(?:hey jovie[, ]+|jovie[, ]+))?(?:(?:can|could|would) you )?(?:please )?(?:open|show me|take me to|go to|bring up|switch to|pull up|let me see) (?:my |the )?(.+?)(?: please)?$/;

export function resolveVoiceNavigationRequest(transcript: string) {
  const normalized = transcript
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!?]+$/, '');
  const [, view] = requestPattern.exec(normalized) ?? [];
  const target = view ? aliases.get(view) : undefined;

  return {
    target:
      target &&
      voiceNavigationTool.parameters.properties.target.enum.includes(target)
        ? target
        : null,
  };
}

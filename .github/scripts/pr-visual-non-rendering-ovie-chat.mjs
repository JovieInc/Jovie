// Chat and Ovie server handlers.
export const OVIE_CHAT_FILES = [
  'apps/web/app/api/chat/confirm-edit/route.ts',
  'apps/web/lib/ovie/summer-turn-admission.ts',
  // Speaker choice, Eve admission, and the chat HTTP handler return events,
  // not markup. Speaker/admission suites prove the hop (JOV-14997, JOV-14998).
  'apps/web/app/api/chat/route.ts',
  'apps/web/lib/ovie/summer-eve-speaker.ts',
  'apps/web/lib/ovie/summer-failure.ts',
  'apps/web/lib/ovie/summer-forbidden-fallbacks.ts',
  'apps/web/lib/ovie/summer-fast-speaker.ts',
  'apps/web/lib/ovie/summer-stream.ts',
  'apps/web/lib/ovie/summer-transport.ts',
];

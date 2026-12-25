export interface StreamErrorInfo {
  /** True once the model sent any text or started any action this turn. */
  readonly replyStarted: boolean;
}

/** Chunks that put a reply or an action in front of the artist. */
const REPLY_CHUNK_TYPES: ReadonlySet<string> = new Set([
  'text-delta',
  'source',
  'file',
  'tool-input-start',
  'tool-call',
  'tool-result',
]);

/** Stream start, step, reasoning and error chunks are not a reply. */
export function isReplyChunk(chunk: { readonly type: string }): boolean {
  return REPLY_CHUNK_TYPES.has(chunk.type);
}

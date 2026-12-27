import type { UIMessage } from 'ai';
import type { ChatMessage, ChatTurn } from '@/lib/db/schema/chat';

/** What reserving a chat turn hands to the surface that answers it. */
export type ReserveChatTurnResult =
  | {
      readonly outcome: 'reserved';
      readonly conversationId: string;
      readonly turn: ChatTurn;
      /** Saved artist chat before this turn; answering without it forgets. */
      readonly earlierTurns: UIMessage[];
    }
  | {
      readonly outcome: 'duplicate_completed';
      readonly conversationId: string;
      readonly turn: ChatTurn;
      readonly messages: ChatMessage[];
    }
  | {
      readonly outcome: 'duplicate_in_progress';
      readonly conversationId: string;
      readonly turn: ChatTurn;
    };

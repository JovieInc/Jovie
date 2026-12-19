import { FileAudio2, Paperclip } from 'lucide-react';
import { vi } from 'vitest';
import {
  CHAT_COMPOSER_UPLOAD_AUDIO_HINT,
  CHAT_COMPOSER_UPLOAD_AUDIO_LABEL,
} from '@/components/jovie/chat-composer-copy';
import type { PickerActionItem } from '@/components/jovie/components/picker-rows';

export function composerAttachmentActions(
  onSelectAttach = vi.fn(),
  onSelectAudio = vi.fn()
): readonly PickerActionItem[] {
  return [
    {
      kind: 'action',
      action: {
        id: 'attach-files',
        label: 'Attach Files',
        description: 'Upload or browse',
        icon: Paperclip,
        onSelect: onSelectAttach,
      },
    },
    {
      kind: 'action',
      action: {
        id: 'upload-audio',
        label: CHAT_COMPOSER_UPLOAD_AUDIO_LABEL,
        description: CHAT_COMPOSER_UPLOAD_AUDIO_HINT,
        icon: FileAudio2,
        onSelect: onSelectAudio,
      },
    },
  ];
}

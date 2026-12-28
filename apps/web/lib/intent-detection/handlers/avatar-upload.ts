import type { CRUDHandler, CRUDResult } from './types';

export const avatarUploadHandler: CRUDHandler = {
  async handle(): Promise<CRUDResult> {
    return {
      success: true,
      message: 'Open Jovie on the web to change your profile photo.',
      clientAction: 'propose_avatar_upload',
    };
  },
};

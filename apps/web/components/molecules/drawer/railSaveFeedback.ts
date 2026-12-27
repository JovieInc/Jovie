export const railSaveFeedback = {
  conflict: { message: 'Changed on another device', retry: 'Keep Mine' },
  failure: { message: "Didn't save. It's still here.", retry: 'Save Again' },
} as const;

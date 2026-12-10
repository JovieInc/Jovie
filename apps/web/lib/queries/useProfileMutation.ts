'use client';

/**
 * Profile mutation hooks using TanStack Query.
 *
 * Provides consistent mutation handling for profile updates with:
 * - Optimistic updates for instant feedback
 * - Automatic cache invalidation
 * - Error handling with rollback
 * - Toast notifications
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { PersonFactUnit } from '@/lib/profile/person-facts/registry';
import { createMutationFn, FetchError } from './fetch';
import { queryKeys } from './keys';
import { handleMutationError } from './mutation-utils';
import { uploadAvatarToBlob } from './useAvatarUploadMutation';

// ============================================================================
// Types
// ============================================================================

/**
 * Profile settings update payload.
 */
export interface ProfileSettingsUpdate {
  hometown?: string | null;
  personFactsUnit?: PersonFactUnit;
}

/**
 * Profile update payload for display name, username, avatar, and other fields.
 */
export interface ProfileUpdateInput {
  profileId: string;
  /** Compare-and-swap token returned by the previous profile response. */
  expectedVersion?: number;
  updates: {
    displayName?: string;
    username?: string;
    avatarUrl?: string;
    bio?: string;
    isPublic?: boolean;
    location?: string | null;
    hometown?: string | null;
    // Music links (camelCase to match API validation schema)
    spotifyUrl?: string | null;
    appleMusicUrl?: string | null;
    youtubeUrl?: string | null;
    // Genre tags
    genres?: string[];
    // Career highlights for AI-generated playlist pitches
    careerHighlights?: string;
    // Target Spotify playlists for pitch generation
    targetPlaylists?: string[];
    // Settings object for feature flags
    settings?: ProfileSettingsUpdate;
  };
}

/**
 * Profile data returned from API.
 */
export interface ProfileData {
  id: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  location?: string | null;
  settings?: Record<string, unknown> | null;
  creatorType: string | null;
  isPublic: boolean;
  profileEditVersion: number;
}

/**
 * Response from profile update API.
 */
export interface ProfileUpdateResponse {
  profile: ProfileData;
  warning?: string;
}

// ============================================================================
// Mutation Functions
// ============================================================================

const updateProfileApi = createMutationFn<
  ProfileUpdateInput,
  ProfileUpdateResponse
>(
  '/api/dashboard/profile',
  'PUT',
  // Profile saves may fan out through Clerk sync and cache invalidation,
  // so the default 10s mutation timeout can abort valid requests and cause
  // autosave retries with duplicate writes during local/dev runs.
  { timeout: 30_000 }
);
// ============================================================================
// Profile Update Mutation
// ============================================================================

export interface UseProfileMutationOptions {
  /** ID of the currently selected profile; it may change during a mutation. */
  profileId: string | undefined;
  /** Called on successful update */
  onSuccess?: (data: ProfileUpdateResponse) => void;
  /** Called on error */
  onError?: (error: Error) => void;
  /** Suppress toast notifications */
  silent?: boolean;
}

/**
 * Hook for updating profile (display name, username).
 *
 * Features:
 * - Optimistic updates for instant UI feedback
 * - Automatic rollback on error
 * - Cache invalidation for related queries
 *
 * @example
 * ```tsx
 * const { mutate: updateProfile, isPending } = useProfileMutation({
 *   profileId: selectedProfile?.id,
 *   onSuccess: (data) => console.log('Updated:', data.profile),
 * });
 *
 * // Update display name
 * updateProfile({ updates: { displayName: 'New Name' } });
 * ```
 */
export function useProfileMutation(options: UseProfileMutationOptions) {
  const queryClient = useQueryClient();
  const { profileId, onSuccess, onError, silent = false } = options;
  const activeProfileIdRef = useRef(profileId);
  useEffect(() => {
    activeProfileIdRef.current = profileId;
  }, [profileId]);

  return useMutation({
    mutationFn: (variables: ProfileUpdateInput) => {
      if (!profileId || variables.profileId !== profileId) {
        throw new Error('Profile changed before the update could start.');
      }
      return updateProfileApi(variables);
    },

    onMutate: async variables => {
      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: queryKeys.user.profile() });
      await queryClient.cancelQueries({ queryKey: queryKeys.dashboard.all });

      // Snapshot current state for rollback
      const previousProfile = queryClient.getQueryData<ProfileData>(
        queryKeys.user.profile()
      );

      // Optimistically update the cache
      const ownsProfileCache =
        profileId === variables.profileId &&
        previousProfile?.id === variables.profileId;
      if (ownsProfileCache) {
        queryClient.setQueryData(
          queryKeys.user.profile(),
          (old: ProfileData | undefined) => {
            if (!old) return old;
            return {
              ...old,
              ...variables.updates,
            };
          }
        );
      }

      return {
        previousProfile,
        profileId: variables.profileId,
        ownsProfileCache,
      };
    },

    onSuccess: (data, variables) => {
      const currentProfile = queryClient.getQueryData<ProfileData>(
        queryKeys.user.profile()
      );
      const stillOwnsActiveProfile =
        activeProfileIdRef.current === variables.profileId &&
        (!currentProfile || currentProfile.id === variables.profileId);
      if (stillOwnsActiveProfile) {
        queryClient.setQueryData(queryKeys.user.profile(), data.profile);
      }

      // Invalidate related queries
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });

      if (stillOwnsActiveProfile) {
        onSuccess?.(data);
      }
    },

    onError: (error, variables, context) => {
      const currentProfile = queryClient.getQueryData<ProfileData>(
        queryKeys.user.profile()
      );
      const stillOwnsActiveProfile =
        activeProfileIdRef.current === variables.profileId &&
        (!currentProfile || currentProfile.id === variables.profileId);

      // Roll back only if this mutation still owns the active profile cache.
      if (
        stillOwnsActiveProfile &&
        context?.ownsProfileCache &&
        context.previousProfile
      ) {
        queryClient.setQueryData(
          queryKeys.user.profile(),
          context.previousProfile
        );
      }

      if (stillOwnsActiveProfile && !silent) {
        handleMutationError(error, 'Failed to update profile');
      }

      if (stillOwnsActiveProfile) {
        onError?.(error instanceof Error ? error : new Error('Update failed'));
      }
    },

    // Always revalidate after mutation to ensure server truth
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.user.profile() });
    },

    // Don't retry on validation errors
    retry: (failureCount, error) => {
      if (error instanceof FetchError && error.isClientError()) {
        return false;
      }
      return failureCount < 2;
    },
  });
}

// ============================================================================
// Avatar Upload Mutation
// ============================================================================

export interface UseAvatarMutationOptions {
  profileId: string | undefined;
  /** Called on successful upload with the new avatar URL */
  onSuccess?: (avatarUrl: string) => void;
  /** Called on error */
  onError?: (error: Error) => void;
}

/**
 * Hook for uploading and updating profile avatar.
 *
 * Handles the two-step process:
 * 1. Upload image to blob storage
 * 2. Update profile with new avatar URL
 *
 * @example
 * ```tsx
 * const { mutate: uploadAvatar, isPending } = useAvatarMutation({
 *   profileId: selectedProfile?.id,
 *   onSuccess: (url) => console.log('New avatar:', url),
 * });
 *
 * // Upload avatar
 * uploadAvatar(file);
 * ```
 */
export function useAvatarMutation(options: UseAvatarMutationOptions) {
  const queryClient = useQueryClient();
  const { onSuccess, onError } = options;

  return useMutation({
    mutationFn: async (file: File): Promise<string> => {
      const profileId = options.profileId;
      if (!profileId) {
        throw new Error('Missing profile id; please refresh and try again.');
      }

      // Step 1: Upload to blob storage
      const blobUrl = await uploadAvatarToBlob(file);

      // Step 2: Update profile with new URL
      await updateProfileApi({ profileId, updates: { avatarUrl: blobUrl } });

      return blobUrl;
    },

    onMutate: async () => {
      const profileId = options.profileId;

      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: queryKeys.user.profile() });

      // Snapshot for rollback
      const previousProfile = queryClient.getQueryData<ProfileData>(
        queryKeys.user.profile()
      );

      return { previousProfile, profileId };
    },

    onSuccess: (avatarUrl, _file, context) => {
      // Only update the profile that owned this upload. The selected profile
      // may have changed while the blob and profile requests were in flight.
      queryClient.setQueryData(
        queryKeys.user.profile(),
        (old: ProfileData | undefined) => {
          if (!old || old.id !== context.profileId) return old;
          return { ...old, avatarUrl };
        }
      );

      // Invalidate related queries
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });

      onSuccess?.(avatarUrl);
    },

    onError: (error, _variables, context) => {
      // Roll back only if this upload still owns the selected profile cache.
      const currentProfile = queryClient.getQueryData<ProfileData>(
        queryKeys.user.profile()
      );
      if (
        context?.previousProfile &&
        currentProfile?.id === context.profileId
      ) {
        queryClient.setQueryData(
          queryKeys.user.profile(),
          context.previousProfile
        );
      }

      handleMutationError(error, 'Failed to upload avatar');
      onError?.(error instanceof Error ? error : new Error('Upload failed'));
    },

    // Always revalidate after mutation to ensure server truth
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.user.profile() });
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    },

    retry: false, // Don't retry uploads
  });
}

// ============================================================================
// Combined Profile Save (for auto-save scenarios)
// ============================================================================

/**
 * Lightweight mutation for silent profile saves (used by auto-save).
 * No toasts, optimized for frequent calls.
 */
export function useProfileSaveMutation(profileId: string | undefined) {
  const queryClient = useQueryClient();
  const activeProfileIdRef = useRef(profileId);
  useEffect(() => {
    activeProfileIdRef.current = profileId;
  }, [profileId]);

  return useMutation({
    mutationFn: (variables: ProfileUpdateInput) => {
      if (!profileId || variables.profileId !== profileId) {
        throw new Error('Profile changed before the update could start.');
      }
      return updateProfileApi(variables);
    },

    onSuccess: (data, variables) => {
      const currentProfile = queryClient.getQueryData<ProfileData>(
        queryKeys.user.profile()
      );
      if (
        activeProfileIdRef.current === variables.profileId &&
        (!currentProfile || currentProfile.id === variables.profileId)
      ) {
        queryClient.setQueryData(queryKeys.user.profile(), data.profile);
      }
    },

    onError: (_error, variables) => {
      // Invalidate to refetch correct state
      if (activeProfileIdRef.current === variables.profileId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.user.profile() });
      }
    },

    // Don't retry - auto-save will trigger again
    retry: false,
  });
}

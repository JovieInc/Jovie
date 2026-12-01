'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createCreatorAgent,
  createTaskCollaborator,
  deleteCreatorAgent,
  reviewTaskAgentWork,
  updateCreatorAgent,
} from '@/app/app/(shell)/dashboard/tasks/task-assignee-actions';
import { queryKeys } from './keys';
import { invalidateTaskQueries } from './useTaskMutations';

export function useCreateCreatorAgentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createCreatorAgent,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.tasks.assignees(),
      });
    },
  });
}

export function useUpdateCreatorAgentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      agentId,
      data,
    }: {
      readonly agentId: string;
      readonly data: Parameters<typeof updateCreatorAgent>[1];
    }) => updateCreatorAgent(agentId, data),
    onSuccess: async () => {
      await invalidateTaskQueries(queryClient);
    },
  });
}

export function useDeleteCreatorAgentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (agentId: string) => deleteCreatorAgent(agentId),
    onSuccess: async () => {
      await invalidateTaskQueries(queryClient);
    },
  });
}

export function useCreateTaskCollaboratorMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createTaskCollaborator,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.tasks.assignees(),
      });
    },
  });
}

export function useReviewTaskAgentWorkMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: reviewTaskAgentWork,
    onSuccess: async () => {
      await invalidateTaskQueries(queryClient, { includeStats: true });
    },
  });
}

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { labelsQueryKey } from '@/lib/labels';

/** All labels of a project (active + inactive), ordered by position. */
export function useLabels(projectId: string | undefined) {
  return useQuery({
    queryKey: labelsQueryKey(projectId ?? ''),
    queryFn: () => api.getLabels(projectId!),
    enabled: !!projectId,
    staleTime: 60_000,
  });
}

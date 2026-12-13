import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";

/** 4xx errors (validation, not found, auth) will not change on retry; network and 5xx errors might. */
function shouldRetry(failureCount: number, error: unknown) {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 1;
}

/**
 * One cache for all server data. Pages that need the same data (the profile is used by
 * Profile, Insurance, the assistant and the emergency screens) share a single request.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: shouldRetry,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: false,
    },
  },
});

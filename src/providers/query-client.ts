import { QueryClient } from "@tanstack/react-query";

// One shared cache for the whole app. Data stays fresh for 5 minutes, so
// switching tabs shows cached data instantly instead of refetching.
// Writes call queryClient.invalidateQueries for the keys they change.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

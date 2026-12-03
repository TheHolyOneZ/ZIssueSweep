import { QueryClient } from "@tanstack/react-query";
import { isApiError } from "./ipc";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => {
        if (
          isApiError(error) &&
          ["validation", "notFound", "unauthorized", "forbidden", "noAccount"].includes(error.kind)
        )
          return false;
        return count < 1;
      },
    },
    mutations: { retry: false },
  },
});

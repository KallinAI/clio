import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const FAILED = "That did not work. Please try again.";

/**
 * Something this phone does or does not do by itself. It is the same wherever
 * it is shown, so switching it in one place shows in the other. `write` says
 * why it did not work, or nothing. None of it needs a connection.
 */
export function usePhoneSetting<T>(name: string, read: () => Promise<T>, write: (to: T) => Promise<string | null>) {
  const client = useQueryClient();
  const queryKey = ["on this phone", name];
  const { data } = useQuery({ queryKey, queryFn: read, networkMode: "always" });
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (to: T) => {
      const problem = await write(to).catch(() => FAILED);
      if (problem !== null) throw new Error(problem);
    },
    onSuccess: (_, to) => client.setQueryData(queryKey, to),
  });
  return { value: data, change: change.mutate, busy: data === undefined || change.isPending, problem: change.error?.message ?? null };
}

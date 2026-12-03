import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { parseDbTimestamp } from "@/client/lib/db-timestamp";
import { formatRelativeTime } from "@/client/lib/relative-time";
import {
  getAutopilotOverview,
  listContentQueue,
} from "@/serverFunctions/autopilot";

export type AutopilotOverview = Awaited<
  ReturnType<typeof getAutopilotOverview>
>;
export type ContentQueueItem = Awaited<
  ReturnType<typeof listContentQueue>
>[number];
export type ContentStatus = ContentQueueItem["status"];

const autopilotKey = (projectId: string) => ["autopilot", projectId] as const;

// The scheduler works in the background, so both reads refresh on their own
// instead of trusting the app-wide 5-minute staleTime.
export const autopilotOverviewOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...autopilotKey(projectId), "overview"],
    queryFn: () => getAutopilotOverview({ data: { projectId } }),
    staleTime: 0,
    refetchInterval: 60_000,
  });

export const contentQueueOptions = (projectId: string) =>
  queryOptions({
    queryKey: [...autopilotKey(projectId), "queue"],
    queryFn: () => listContentQueue({ data: { projectId } }),
    staleTime: 0,
    refetchInterval: 60_000,
  });

/** Refetches everything on the page after a change. */
export function useRefreshAutopilot(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: autopilotKey(projectId) });
}

/** "5 minutes ago" for a timestamp from either database. */
export function timeAgo(value: string): string {
  const date = parseDbTimestamp(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatRelativeTime(date.toISOString());
}

const whenFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "Thu, Dec 4, 9:00 AM" in the viewer's own timezone. */
export function formatWhen(value: string): string {
  const date = parseDbTimestamp(value);
  return Number.isNaN(date.getTime()) ? value : whenFormat.format(date);
}

export function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/**
 * Autopilot actions return expected failures (a draft that changed, a CMS
 * that refused) as values, because the server sends thrown errors to the
 * browser as bare codes. This turns them back into errors whose message the
 * page's toasts can show.
 */
export function unwrap<T>(
  outcome: { ok: true; value: T } | { ok: false; error: string },
): T {
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.value;
}

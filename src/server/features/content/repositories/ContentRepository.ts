import { and, desc, eq, gte, inArray, isNotNull, lte, sum } from "drizzle-orm";
import { db } from "@/db";
import {
  contentAutopilot,
  contentItemSources,
  contentItems,
} from "@/db/schema";

export type ContentAutopilotRow = typeof contentAutopilot.$inferSelect;
export type ContentItemRow = typeof contentItems.$inferSelect;
export type ContentItemStatus = ContentItemRow["status"];
export type ContentSourceRow = typeof contentItemSources.$inferSelect;

type AutopilotSettings = Partial<
  Pick<
    ContentAutopilotRow,
    | "enabled"
    | "paused"
    | "postsPerWeek"
    | "timezone"
    | "publishHour"
    | "monthlyBudgetUsd"
    | "authorName"
    | "authorBio"
    | "useSavedKeywords"
    | "useSearchConsole"
    | "useAiPrompts"
    | "nextRunAt"
  >
>;

/** Statuses whose post exists in the CMS and may change there. */
export const IN_CMS_STATUSES: ContentItemStatus[] = [
  "in_cms_draft",
  "approved",
  "scheduled",
];

async function getSettings(
  projectId: string,
): Promise<ContentAutopilotRow | null> {
  const rows = await db
    .select()
    .from(contentAutopilot)
    .where(eq(contentAutopilot.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

async function upsertSettings(input: {
  projectId: string;
  organizationId: string;
  settings: AutopilotSettings;
}): Promise<ContentAutopilotRow> {
  const values = { ...input.settings, updatedAt: new Date().toISOString() };
  const [row] = await db
    .insert(contentAutopilot)
    .values({
      id: crypto.randomUUID(),
      projectId: input.projectId,
      organizationId: input.organizationId,
      ...values,
    })
    .onConflictDoUpdate({ target: contentAutopilot.projectId, set: values })
    .returning();
  if (!row) throw new Error("Failed to save content autopilot settings");
  return row;
}

async function listDueSettings(now: string): Promise<ContentAutopilotRow[]> {
  return db
    .select()
    .from(contentAutopilot)
    .where(
      and(
        eq(contentAutopilot.enabled, true),
        eq(contentAutopilot.paused, false),
        isNotNull(contentAutopilot.nextRunAt),
        lte(contentAutopilot.nextRunAt, now),
      ),
    )
    .orderBy(contentAutopilot.nextRunAt)
    .limit(50);
}

/**
 * Moves the schedule forward only if no other tick already did, so two
 * overlapping ticks can't both start the same run.
 */
async function claimDue(input: {
  id: string;
  observedNextRunAt: string;
  nextRunAt: string;
  skipReason: string | null;
}): Promise<boolean> {
  const rows = await db
    .update(contentAutopilot)
    .set({
      nextRunAt: input.nextRunAt,
      lastRunAt: new Date().toISOString(),
      lastSkipReason: input.skipReason,
    })
    .where(
      and(
        eq(contentAutopilot.id, input.id),
        eq(contentAutopilot.nextRunAt, input.observedNextRunAt),
      ),
    )
    .returning({ id: contentAutopilot.id });
  return rows.length > 0;
}

async function setSkipReason(projectId: string, reason: string | null) {
  await db
    .update(contentAutopilot)
    .set({ lastSkipReason: reason })
    .where(eq(contentAutopilot.projectId, projectId));
}

/** Returns null when the project already has an item for this topic. */
async function insertItem(input: {
  projectId: string;
  organizationId: string;
  keyword: string;
  normalizedKeyword: string;
  source: ContentItemRow["source"];
  reason: string;
}): Promise<ContentItemRow | null> {
  const now = new Date().toISOString();
  const rows = await db
    .insert(contentItems)
    .values({
      id: crypto.randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({
      target: [contentItems.projectId, contentItems.normalizedKeyword],
    })
    .returning();
  return rows[0] ?? null;
}

async function getItem(
  itemId: string,
  projectId: string,
): Promise<ContentItemRow | null> {
  const rows = await db
    .select()
    .from(contentItems)
    .where(
      and(eq(contentItems.id, itemId), eq(contentItems.projectId, projectId)),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function getItemById(itemId: string): Promise<ContentItemRow | null> {
  const rows = await db
    .select()
    .from(contentItems)
    .where(eq(contentItems.id, itemId))
    .limit(1);
  return rows[0] ?? null;
}

async function listItems(
  projectId: string,
  options: { statuses?: ContentItemStatus[]; limit: number },
): Promise<ContentItemRow[]> {
  return db
    .select()
    .from(contentItems)
    .where(
      options.statuses?.length
        ? and(
            eq(contentItems.projectId, projectId),
            inArray(contentItems.status, options.statuses),
          )
        : eq(contentItems.projectId, projectId),
    )
    .orderBy(desc(contentItems.updatedAt))
    .limit(options.limit);
}

/** Items whose CMS post may have changed: checked every tick. */
async function listInCms(limit: number): Promise<ContentItemRow[]> {
  return db
    .select()
    .from(contentItems)
    .where(
      and(
        inArray(contentItems.status, IN_CMS_STATUSES),
        isNotNull(contentItems.cmsPostId),
      ),
    )
    .orderBy(contentItems.updatedAt)
    .limit(limit);
}

async function listNormalizedKeywords(projectId: string): Promise<string[]> {
  const rows = await db
    .select({ keyword: contentItems.normalizedKeyword })
    .from(contentItems)
    .where(eq(contentItems.projectId, projectId));
  return rows.map((row) => row.keyword);
}

async function updateItem(
  itemId: string,
  patch: Partial<Omit<ContentItemRow, "id" | "projectId" | "organizationId">>,
) {
  await db
    .update(contentItems)
    .set({ ...patch, updatedAt: new Date().toISOString() })
    .where(eq(contentItems.id, itemId));
}

/**
 * Moves an item to a new status only from the expected one, so a decision
 * and a background step can't overwrite each other.
 */
async function transition(
  itemId: string,
  from: ContentItemStatus[],
  patch: Partial<
    Omit<ContentItemRow, "id" | "projectId" | "organizationId">
  > & {
    status: ContentItemStatus;
  },
): Promise<boolean> {
  const rows = await db
    .update(contentItems)
    .set({ ...patch, updatedAt: new Date().toISOString() })
    .where(and(eq(contentItems.id, itemId), inArray(contentItems.status, from)))
    .returning({ id: contentItems.id });
  return rows.length > 0;
}

async function addCost(itemId: string, costUsd: number) {
  const item = await getItemById(itemId);
  if (!item) return;
  await db
    .update(contentItems)
    .set({ costUsd: item.costUsd + costUsd })
    .where(eq(contentItems.id, itemId));
}

/** LLM spend on items created since the date (the month's budget). */
async function costSince(projectId: string, since: string): Promise<number> {
  const [row] = await db
    .select({ total: sum(contentItems.costUsd) })
    .from(contentItems)
    .where(
      and(
        eq(contentItems.projectId, projectId),
        gte(contentItems.createdAt, since),
      ),
    );
  return Number(row?.total ?? 0);
}

async function replaceSources(
  itemId: string,
  sources: {
    url: string;
    title: string | null;
    kind: ContentSourceRow["kind"];
  }[],
) {
  await db
    .delete(contentItemSources)
    .where(eq(contentItemSources.contentItemId, itemId));
  for (const source of sources) {
    await db
      .insert(contentItemSources)
      .values({ id: crypto.randomUUID(), contentItemId: itemId, ...source })
      .onConflictDoNothing();
  }
}

/** Google result URLs each existing item was researched from. */
async function listSerpUrlsByItem(
  projectId: string,
): Promise<Map<string, string[]>> {
  const rows = await db
    .select({
      itemId: contentItemSources.contentItemId,
      url: contentItemSources.url,
    })
    .from(contentItemSources)
    .innerJoin(
      contentItems,
      eq(contentItems.id, contentItemSources.contentItemId),
    )
    .where(
      and(
        eq(contentItems.projectId, projectId),
        eq(contentItemSources.kind, "serp"),
      ),
    );
  const byItem = new Map<string, string[]>();
  for (const row of rows) {
    byItem.set(row.itemId, [...(byItem.get(row.itemId) ?? []), row.url]);
  }
  return byItem;
}

async function listSources(itemId: string): Promise<ContentSourceRow[]> {
  return db
    .select()
    .from(contentItemSources)
    .where(eq(contentItemSources.contentItemId, itemId));
}

export const ContentRepository = {
  getSettings,
  upsertSettings,
  listDueSettings,
  claimDue,
  setSkipReason,
  insertItem,
  getItem,
  getItemById,
  listItems,
  listInCms,
  listNormalizedKeywords,
  updateItem,
  transition,
  addCost,
  costSince,
  replaceSources,
  listSerpUrlsByItem,
  listSources,
};

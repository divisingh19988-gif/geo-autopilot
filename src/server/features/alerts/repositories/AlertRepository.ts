import { and, count, desc, eq, gte, isNotNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { alertChannels, alertEvents } from "@/db/schema";

export type AlertChannelRow = typeof alertChannels.$inferSelect;
export type AlertEventRow = typeof alertEvents.$inferSelect;

type ChannelSettings = Partial<
  Pick<
    AlertChannelRow,
    | "enabled"
    | "notifyContent"
    | "notifyHealth"
    | "notifyRank"
    | "notifyAi"
    | "notifyBacklinks"
    | "notifyAudit"
    | "weeklyDigest"
    | "rankDropThreshold"
    | "rankMinVolume"
    | "dailyCap"
    | "balanceThresholdUsd"
  >
>;

async function getChannel(projectId: string): Promise<AlertChannelRow | null> {
  const rows = await db
    .select()
    .from(alertChannels)
    .where(eq(alertChannels.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

/** A new webhook URL clears a "webhook gone" state. */
async function upsertChannel(input: {
  projectId: string;
  organizationId: string;
  slackWebhookUrl: string;
  settings: ChannelSettings;
}): Promise<AlertChannelRow> {
  const values = {
    slackWebhookUrl: input.slackWebhookUrl,
    disabledReason: null,
    ...input.settings,
    updatedAt: new Date().toISOString(),
  };
  const [row] = await db
    .insert(alertChannels)
    .values({
      id: crypto.randomUUID(),
      projectId: input.projectId,
      organizationId: input.organizationId,
      ...values,
    })
    .onConflictDoUpdate({ target: alertChannels.projectId, set: values })
    .returning();
  if (!row) throw new Error("Failed to save the alert channel");
  return row;
}

/** Projects that asked for alerts, with their organization. */
async function listEnabledChannels() {
  return db
    .select({
      projectId: alertChannels.projectId,
      organizationId: alertChannels.organizationId,
    })
    .from(alertChannels)
    .where(eq(alertChannels.enabled, true));
}

async function updateSettings(projectId: string, settings: ChannelSettings) {
  await db
    .update(alertChannels)
    .set({ ...settings, updatedAt: new Date().toISOString() })
    .where(eq(alertChannels.projectId, projectId));
}

async function disableChannel(projectId: string, reason: string) {
  await db
    .update(alertChannels)
    .set({ disabledReason: reason, updatedAt: new Date().toISOString() })
    .where(eq(alertChannels.projectId, projectId));
}

async function markDigestSent(projectId: string, at: string) {
  await db
    .update(alertChannels)
    .set({ lastDigestAt: at })
    .where(eq(alertChannels.projectId, projectId));
}

async function deleteChannel(projectId: string) {
  await db.delete(alertChannels).where(eq(alertChannels.projectId, projectId));
}

/** Inserts the event, or returns null when the same change was already raised. */
async function insertEvent(input: {
  projectId: string;
  organizationId: string;
  type: string;
  severity: AlertEventRow["severity"];
  title: string;
  body: string;
  link: string | null;
  dedupeKey: string;
}): Promise<AlertEventRow | null> {
  const rows = await db
    .insert(alertEvents)
    .values({
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing({
      target: [alertEvents.projectId, alertEvents.dedupeKey],
    })
    .returning();
  return rows[0] ?? null;
}

async function markEvents(
  ids: string[],
  result: { sentAt: string } | { sendError: string },
) {
  for (const id of ids) {
    await db.update(alertEvents).set(result).where(eq(alertEvents.id, id));
  }
}

async function countSentSince(projectId: string, since: string) {
  const [row] = await db
    .select({ value: count() })
    .from(alertEvents)
    .where(
      and(
        eq(alertEvents.projectId, projectId),
        isNotNull(alertEvents.sentAt),
        gte(alertEvents.sentAt, since),
      ),
    );
  return row?.value ?? 0;
}

async function listEvents(projectId: string, limit: number) {
  return db
    .select()
    .from(alertEvents)
    .where(eq(alertEvents.projectId, projectId))
    .orderBy(desc(alertEvents.createdAt))
    .limit(limit);
}

async function pruneEventsBefore(before: string) {
  await db.delete(alertEvents).where(lt(alertEvents.createdAt, before));
}

export const AlertRepository = {
  getChannel,
  listEnabledChannels,
  upsertChannel,
  updateSettings,
  disableChannel,
  markDigestSent,
  deleteChannel,
  insertEvent,
  markEvents,
  countSentSince,
  listEvents,
  pruneEventsBefore,
};

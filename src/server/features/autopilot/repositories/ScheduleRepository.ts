import { and, desc, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  audits,
  auditSchedules,
  backlinkMonitorDomains,
  backlinkMonitors,
  backlinkSnapshots,
} from "@/db/schema";
import { AuditStatus } from "@/shared/audit-status";

export type AuditScheduleRow = typeof auditSchedules.$inferSelect;
export type BacklinkMonitorRow = typeof backlinkMonitors.$inferSelect;

const now = () => new Date().toISOString();

async function getAuditSchedule(projectId: string) {
  const rows = await db
    .select()
    .from(auditSchedules)
    .where(eq(auditSchedules.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

async function saveAuditSchedule(input: {
  projectId: string;
  organizationId: string;
  enabled: boolean;
  interval: AuditScheduleRow["interval"];
  maxPages: number;
  nextRunAt: string | null;
}) {
  const values = { ...input, updatedAt: now() };
  await db
    .insert(auditSchedules)
    .values({ id: crypto.randomUUID(), ...values })
    .onConflictDoUpdate({ target: auditSchedules.projectId, set: values });
}

async function listDueAuditSchedules(at: string) {
  return db
    .select()
    .from(auditSchedules)
    .where(
      and(
        eq(auditSchedules.enabled, true),
        isNotNull(auditSchedules.nextRunAt),
        lte(auditSchedules.nextRunAt, at),
      ),
    )
    .limit(20);
}

/** Moves the schedule forward unless another tick already did. */
async function claimAuditSchedule(input: {
  id: string;
  observedNextRunAt: string;
  nextRunAt: string;
}) {
  const rows = await db
    .update(auditSchedules)
    .set({ nextRunAt: input.nextRunAt, updatedAt: now() })
    .where(
      and(
        eq(auditSchedules.id, input.id),
        eq(auditSchedules.nextRunAt, input.observedNextRunAt),
      ),
    )
    .returning({ id: auditSchedules.id });
  return rows.length > 0;
}

async function recordAuditRun(
  id: string,
  result: { lastAuditId: string } | { lastSkipReason: string },
) {
  await db
    .update(auditSchedules)
    .set({
      lastAuditId: "lastAuditId" in result ? result.lastAuditId : null,
      lastSkipReason: "lastSkipReason" in result ? result.lastSkipReason : null,
      updatedAt: now(),
    })
    .where(eq(auditSchedules.id, id));
}

/** The project's two latest completed audits, newest first. */
async function latestCompletedAudits(projectId: string) {
  return db
    .select({ id: audits.id, completedAt: audits.completedAt })
    .from(audits)
    .where(
      and(
        eq(audits.projectId, projectId),
        eq(audits.status, AuditStatus.Completed),
      ),
    )
    .orderBy(desc(audits.completedAt))
    .limit(2);
}

async function getBacklinkMonitor(projectId: string) {
  const rows = await db
    .select()
    .from(backlinkMonitors)
    .where(eq(backlinkMonitors.projectId, projectId))
    .limit(1);
  return rows[0] ?? null;
}

async function saveBacklinkMonitor(input: {
  projectId: string;
  organizationId: string;
  enabled: boolean;
  nextRunAt: string | null;
}) {
  const values = { ...input, updatedAt: now() };
  await db
    .insert(backlinkMonitors)
    .values({ id: crypto.randomUUID(), ...values })
    .onConflictDoUpdate({ target: backlinkMonitors.projectId, set: values });
}

async function listDueBacklinkMonitors(at: string) {
  return db
    .select()
    .from(backlinkMonitors)
    .where(
      and(
        eq(backlinkMonitors.enabled, true),
        isNotNull(backlinkMonitors.nextRunAt),
        lte(backlinkMonitors.nextRunAt, at),
      ),
    )
    .limit(20);
}

async function claimBacklinkMonitor(input: {
  id: string;
  observedNextRunAt: string;
  nextRunAt: string;
}) {
  const rows = await db
    .update(backlinkMonitors)
    .set({ nextRunAt: input.nextRunAt, lastRunAt: now(), updatedAt: now() })
    .where(
      and(
        eq(backlinkMonitors.id, input.id),
        eq(backlinkMonitors.nextRunAt, input.observedNextRunAt),
      ),
    )
    .returning({ id: backlinkMonitors.id });
  return rows.length > 0;
}

async function setBacklinkSkipReason(id: string, reason: string | null) {
  await db
    .update(backlinkMonitors)
    .set({ lastSkipReason: reason })
    .where(eq(backlinkMonitors.id, id));
}

/** Referring domains currently live (not marked lost). */
async function liveDomains(projectId: string): Promise<string[]> {
  const rows = await db
    .select({ domain: backlinkMonitorDomains.domain })
    .from(backlinkMonitorDomains)
    .where(
      and(
        eq(backlinkMonitorDomains.projectId, projectId),
        isNull(backlinkMonitorDomains.lostAt),
      ),
    );
  return rows.map((row) => row.domain);
}

async function countDomainsEverSeen(projectId: string): Promise<number> {
  const rows = await db
    .select({ id: backlinkMonitorDomains.id })
    .from(backlinkMonitorDomains)
    .where(eq(backlinkMonitorDomains.projectId, projectId))
    .limit(1);
  return rows.length;
}

/** Records this run's domains: new or returning ones live, missing ones lost. */
async function recordDomains(input: {
  projectId: string;
  seen: string[];
  lost: string[];
}) {
  const at = now();
  for (const domain of input.seen) {
    await db
      .insert(backlinkMonitorDomains)
      .values({
        id: crypto.randomUUID(),
        projectId: input.projectId,
        domain,
        firstSeenAt: at,
        lastSeenAt: at,
      })
      .onConflictDoUpdate({
        target: [
          backlinkMonitorDomains.projectId,
          backlinkMonitorDomains.domain,
        ],
        set: { lastSeenAt: at, lostAt: null },
      });
  }
  if (input.lost.length) {
    await db
      .update(backlinkMonitorDomains)
      .set({ lostAt: at })
      .where(
        and(
          eq(backlinkMonitorDomains.projectId, input.projectId),
          inArray(backlinkMonitorDomains.domain, input.lost),
        ),
      );
  }
}

async function insertBacklinkSnapshot(
  values: typeof backlinkSnapshots.$inferInsert,
) {
  await db.insert(backlinkSnapshots).values({ ...values, capturedAt: now() });
}

export const ScheduleRepository = {
  getAuditSchedule,
  saveAuditSchedule,
  listDueAuditSchedules,
  claimAuditSchedule,
  recordAuditRun,
  latestCompletedAudits,
  getBacklinkMonitor,
  saveBacklinkMonitor,
  listDueBacklinkMonitors,
  claimBacklinkMonitor,
  setBacklinkSkipReason,
  liveDomains,
  countDomainsEverSeen,
  recordDomains,
  insertBacklinkSnapshot,
};

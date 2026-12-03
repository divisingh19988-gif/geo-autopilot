import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { AuditService } from "@/server/features/audit/services/AuditService";
import { getIssueTypePageCountsForAudit } from "@/server/features/audit/repositories/auditSummaryQueries";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { detectAuditChanges } from "@/server/features/alerts/detectors";
import { AlertRepository } from "@/server/features/alerts/repositories/AlertRepository";
import { describeError } from "@/server/lib/errors";
import { ScheduleRepository } from "../repositories/ScheduleRepository";
import { isProjectPaused } from "./paused";

const DAY_MS = 24 * 60 * 60 * 1000;
const LOOKBACK_MS = 2 * DAY_MS;

export function nextAuditRun(from: Date, interval: "weekly" | "monthly"): Date {
  return new Date(from.getTime() + (interval === "weekly" ? 7 : 30) * DAY_MS);
}

/**
 * Starts the audits that are due, through the same service as the Audit
 * page. The schedule moves forward before the start, so one failing site
 * doesn't block the others.
 */
export async function runScheduledAudits(now: Date) {
  for (const schedule of await ScheduleRepository.listDueAuditSchedules(
    now.toISOString(),
  )) {
    if (await isProjectPaused(schedule.projectId)) continue;
    const claimed = await ScheduleRepository.claimAuditSchedule({
      id: schedule.id,
      observedNextRunAt: schedule.nextRunAt!,
      nextRunAt: nextAuditRun(now, schedule.interval).toISOString(),
    });
    if (!claimed) continue;
    try {
      const project = await ProjectRepository.getProjectForOrganization(
        schedule.projectId,
        schedule.organizationId,
      );
      if (!project?.domain) throw new Error("The project has no website.");
      const { auditId } = await AuditService.startAudit({
        actorUserId: "system",
        billingCustomer: {
          organizationId: schedule.organizationId,
          userId: "system",
          userEmail: "autopilot@geo-autopilot.local",
          projectId: schedule.projectId,
        },
        projectId: schedule.projectId,
        startUrl: project.domain,
        maxPages: schedule.maxPages,
        limitTier: "self_hosted",
      });
      await ScheduleRepository.recordAuditRun(schedule.id, {
        lastAuditId: auditId,
      });
    } catch (error) {
      await ScheduleRepository.recordAuditRun(schedule.id, {
        lastSkipReason: describeError(error),
      });
    }
  }
}

/**
 * Compares each watched project's newest completed audit (finished in the
 * last two days, scheduled or not) with the one before it, and raises new
 * critical issue types. The alert names the audit, so it is raised once.
 */
export async function watchAudits(now: Date) {
  const since = new Date(now.getTime() - LOOKBACK_MS).toISOString();
  for (const project of await AlertRepository.listEnabledChannels()) {
    const [current, previous] = await ScheduleRepository.latestCompletedAudits(
      project.projectId,
    );
    if (!current?.completedAt || current.completedAt < since) continue;
    const alerts = detectAuditChanges({
      projectId: project.projectId,
      current: {
        auditId: current.id,
        issues: await getIssueTypePageCountsForAudit(current.id),
      },
      previous: previous
        ? {
            auditId: previous.id,
            issues: await getIssueTypePageCountsForAudit(previous.id),
          }
        : null,
    });
    if (alerts.length) {
      await AlertService.raise({ ...project, alerts });
    }
  }
}

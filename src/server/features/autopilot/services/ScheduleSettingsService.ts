import { AppError } from "@/server/lib/errors";
import { ScheduleRepository } from "../repositories/ScheduleRepository";

interface Scope {
  projectId: string;
  organizationId: string;
}

const MAX_AUDIT_PAGES = 1000;

/** Turning a schedule on runs it at the next scheduler tick. */
async function setAuditSchedule(
  scope: Scope,
  input: {
    enabled: boolean;
    interval?: "weekly" | "monthly";
    maxPages?: number;
  },
) {
  const current = await ScheduleRepository.getAuditSchedule(scope.projectId);
  const maxPages = input.maxPages ?? current?.maxPages ?? 100;
  if (
    !Number.isInteger(maxPages) ||
    maxPages < 10 ||
    maxPages > MAX_AUDIT_PAGES
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Pages per audit must be 10 to ${MAX_AUDIT_PAGES}.`,
    );
  }
  const turningOn = input.enabled && !current?.enabled;
  await ScheduleRepository.saveAuditSchedule({
    ...scope,
    enabled: input.enabled,
    interval: input.interval ?? current?.interval ?? "weekly",
    maxPages,
    nextRunAt: input.enabled
      ? turningOn
        ? new Date().toISOString()
        : (current?.nextRunAt ?? new Date().toISOString())
      : null,
  });
  return ScheduleRepository.getAuditSchedule(scope.projectId);
}

async function setBacklinkMonitoring(
  scope: Scope,
  input: { enabled: boolean },
) {
  const current = await ScheduleRepository.getBacklinkMonitor(scope.projectId);
  const turningOn = input.enabled && !current?.enabled;
  await ScheduleRepository.saveBacklinkMonitor({
    ...scope,
    enabled: input.enabled,
    nextRunAt: input.enabled
      ? turningOn
        ? new Date().toISOString()
        : (current?.nextRunAt ?? new Date().toISOString())
      : null,
  });
  return ScheduleRepository.getBacklinkMonitor(scope.projectId);
}

async function getSchedules(projectId: string) {
  const [audit, backlinks] = await Promise.all([
    ScheduleRepository.getAuditSchedule(projectId),
    ScheduleRepository.getBacklinkMonitor(projectId),
  ]);
  return { audit, backlinks };
}

export const ScheduleSettingsService = {
  setAuditSchedule,
  setBacklinkMonitoring,
  getSchedules,
};

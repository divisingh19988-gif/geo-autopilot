import { env } from "cloudflare:workers";
import {
  getAuthMode,
  isEveryAppAuthMode,
  isHostedAuthMode,
} from "@/lib/auth-mode";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { watchForChanges } from "@/server/features/alerts/services/changeWatch";
import { ContentRepository } from "@/server/features/content/repositories/ContentRepository";
import { ContentAutopilotService } from "@/server/features/content/services/ContentAutopilotService";
import { nextDraftRun } from "@/server/features/content/services/schedule";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { startWorkflow } from "@/server/lib/startWorkflow";
import { AutopilotStateRepository } from "../repositories/AutopilotStateRepository";
import { runBacklinkMonitors } from "./backlinkMonitor";
import { checkDataforseoBalance } from "./balanceCheck";
import { runScheduledAudits, watchAudits } from "./scheduledAudits";
import { runWeeklyDigests } from "./weeklyDigest";

function isTruthy(value: string | undefined) {
  return ["1", "true", "yes", "on"].includes(value?.trim().toLowerCase() ?? "");
}

/**
 * The autopilot runs on self-hosted installs only. Hosted and Every App
 * modes meter provider calls per customer, which these jobs don't do.
 */
async function autopilotAllowed(): Promise<boolean> {
  const mode = getAuthMode(await getOptionalEnvValue("AUTH_MODE"));
  if (isHostedAuthMode(mode) || isEveryAppAuthMode(mode)) return false;
  return !isTruthy(await getOptionalEnvValue("AUTOPILOT_DISABLED"));
}

/**
 * Starts a content run for every project whose next draft is due. The
 * schedule is moved forward before the start (claim, then start), so a
 * failed or busy project moves on instead of blocking the others. A project
 * with a full review queue skips its turn: drafts nobody reads are waste.
 */
async function startDueContentRuns(now: Date) {
  for (const settings of await ContentRepository.listDueSettings(
    now.toISOString(),
  )) {
    const waiting = await ContentRepository.listItems(settings.projectId, {
      statuses: ["in_cms_draft"],
      limit: settings.postsPerWeek,
    });
    const skipReason =
      waiting.length >= settings.postsPerWeek
        ? `${waiting.length} drafts are waiting for review, so no new one was written.`
        : null;
    const claimed = await ContentRepository.claimDue({
      id: settings.id,
      observedNextRunAt: settings.nextRunAt!,
      nextRunAt: nextDraftRun(now, settings.postsPerWeek).toISOString(),
      skipReason,
    });
    if (!claimed || skipReason) continue;
    try {
      await startWorkflow(
        env.CONTENT_WORKFLOW,
        {
          id: `content-${settings.projectId}-${now.getTime()}`,
          params: {
            projectId: settings.projectId,
            organizationId: settings.organizationId,
          },
        },
        "content",
      );
    } catch (error) {
      console.error(
        `[autopilot] could not start content run for ${settings.projectId}`,
        error,
      );
      await ContentRepository.setSkipReason(
        settings.projectId,
        "The content run couldn't start. It will try again at the next slot.",
      );
    }
  }
}

/** Writes one draft now, outside the schedule (the "Write one now" button). */
export async function startContentRunNow(scope: {
  projectId: string;
  organizationId: string;
}) {
  if (!(await autopilotAllowed())) {
    throw new Error(
      "The autopilot is turned off on this install (AUTOPILOT_DISABLED).",
    );
  }
  await startWorkflow(
    env.CONTENT_WORKFLOW,
    { id: `content-${scope.projectId}-manual-${Date.now()}`, params: scope },
    "content",
  );
}

/** Cron body, every 5 minutes. */
export async function runAutopilotTick(now = new Date()) {
  await AutopilotStateRepository.update({ lastTickAt: now.toISOString() });
  if (!(await autopilotAllowed())) return;
  await startDueContentRuns(now);
  await ContentAutopilotService.syncCmsItems(now);
  // Each job is independent: one failing must not stop the others.
  const jobs = await Promise.allSettled([
    watchForChanges(now),
    watchAudits(now),
    runScheduledAudits(now),
    runBacklinkMonitors(now),
    runWeeklyDigests(now),
  ]);
  for (const job of jobs) {
    if (job.status === "rejected")
      console.error("[autopilot] job failed", job.reason);
  }
}

/** Cron body, daily. */
export async function runAutopilotDaily(now = new Date()) {
  if (!(await autopilotAllowed())) return;
  await AlertService.pruneOldEvents(now);
  await checkDataforseoBalance(now).catch((error: unknown) =>
    console.error("[autopilot] balance check failed", error),
  );
}

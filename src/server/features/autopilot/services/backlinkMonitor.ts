import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { detectBacklinkChanges } from "@/server/features/alerts/detectors";
import {
  fetchBacklinksSummary,
  fetchReferringDomains,
} from "@/server/lib/dataforseo/backlinks";
import { describeError } from "@/server/lib/errors";
import { ScheduleRepository } from "../repositories/ScheduleRepository";
import { isProjectPaused } from "./paused";

// Weekly backlink monitoring: one summary and one referring-domains call per
// project (about 0.02 to 0.05 USD a week on DataForSEO), a row in OpenSEO's
// backlink_snapshots table, and alerts for referring domains gained or lost.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DOMAIN_LIMIT = 1000;

function notActivatedHint(message: string): string {
  return /access denied|not.*(active|subscri)|40[23]/i.test(message)
    ? "DataForSEO refused the Backlinks API call. Backlinks may need to be activated on your DataForSEO account (it can have its own subscription)."
    : message;
}

async function checkProject(monitor: {
  id: string;
  projectId: string;
  organizationId: string;
}) {
  const project = await ProjectRepository.getProjectForOrganization(
    monitor.projectId,
    monitor.organizationId,
  );
  if (!project?.domain) throw new Error("The project has no website.");
  const target = project.domain
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");

  const [summary, referring] = await Promise.all([
    fetchBacklinksSummary({ target }),
    fetchReferringDomains({ target, limit: DOMAIN_LIMIT }),
  ]);
  const stats = summary.data;
  await ScheduleRepository.insertBacklinkSnapshot({
    projectId: monitor.projectId,
    domain: target,
    rank: stats.rank ?? null,
    backlinks: stats.backlinks ?? null,
    referringDomains: stats.referring_domains ?? null,
    brokenBacklinks: stats.broken_backlinks ?? null,
    newBacklinks: stats.new_backlinks ?? null,
    lostBacklinks: stats.lost_backlinks ?? null,
    newReferringDomains:
      stats.new_referring_domains ?? stats.new_reffering_domains ?? null,
    lostReferringDomains:
      stats.lost_referring_domains ?? stats.lost_reffering_domains ?? null,
  });

  const current = [
    ...new Set(
      referring.data.items
        .map((item) => item.domain?.toLowerCase())
        .filter((domain): domain is string => Boolean(domain)),
    ),
  ];
  const firstRun =
    (await ScheduleRepository.countDomainsEverSeen(monitor.projectId)) === 0;
  const previous = new Set(
    await ScheduleRepository.liveDomains(monitor.projectId),
  );
  const currentSet = new Set(current);
  const newDomains = current.filter((domain) => !previous.has(domain));
  // Only the top DOMAIN_LIMIT come back, so a domain that drops out of that
  // window is not proof it was lost; with a full list it is.
  const total = referring.data.totalCount;
  const fullList = total !== null && total <= DOMAIN_LIMIT;
  const lostDomains = fullList
    ? [...previous].filter((domain) => !currentSet.has(domain))
    : [];
  await ScheduleRepository.recordDomains({
    projectId: monitor.projectId,
    seen: current,
    lost: lostDomains,
  });
  // The first run records the baseline; everything would look new.
  if (firstRun) return;
  const alerts = detectBacklinkChanges({
    projectId: monitor.projectId,
    newDomains,
    lostDomains,
    runDate: new Date().toISOString().slice(0, 10),
  });
  if (alerts.length) {
    await AlertService.raise({
      projectId: monitor.projectId,
      organizationId: monitor.organizationId,
      alerts,
    });
  }
}

export async function runBacklinkMonitors(now: Date) {
  for (const monitor of await ScheduleRepository.listDueBacklinkMonitors(
    now.toISOString(),
  )) {
    if (await isProjectPaused(monitor.projectId)) continue;
    const claimed = await ScheduleRepository.claimBacklinkMonitor({
      id: monitor.id,
      observedNextRunAt: monitor.nextRunAt!,
      nextRunAt: new Date(now.getTime() + WEEK_MS).toISOString(),
    });
    if (!claimed) continue;
    try {
      await checkProject(monitor);
      await ScheduleRepository.setBacklinkSkipReason(monitor.id, null);
    } catch (error) {
      const reason = notActivatedHint(describeError(error));
      await ScheduleRepository.setBacklinkSkipReason(monitor.id, reason);
      await AlertService.raise({
        projectId: monitor.projectId,
        organizationId: monitor.organizationId,
        alerts: [
          {
            type: "autopilot_failure",
            severity: "warning",
            title: "Backlink monitoring couldn't run",
            body: reason,
            link: `/p/${monitor.projectId}/autopilot`,
            dedupeKey: `backlinks_failed:${now.toISOString().slice(0, 10)}`,
          },
        ],
      });
    }
  }
}

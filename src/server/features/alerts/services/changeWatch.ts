import { detectAiChanges, detectRankChanges } from "../detectors";
import { ChangeSourceRepository } from "../repositories/ChangeSourceRepository";
import { AlertService } from "./AlertService";

// Turns finished rank and AI visibility runs into alerts. It reads runs from
// the last two days on every tick instead of hooking OpenSEO's workflows, so
// upstream code stays untouched. Every alert's dedupe key names the run it
// came from, so reading the same run again never alerts twice.

const LOOKBACK_MS = 2 * 24 * 60 * 60 * 1000;

export async function watchForChanges(now = new Date()) {
  const since = new Date(now.getTime() - LOOKBACK_MS).toISOString();
  for (const project of await ChangeSourceRepository.listWatchedProjects()) {
    try {
      const rankInputs = await ChangeSourceRepository.recentRankInputs(
        project.projectId,
        since,
      );
      const rankAlerts = rankInputs.flatMap((input) =>
        detectRankChanges(input, {
          dropThreshold: project.rankDropThreshold,
          minVolume: project.rankMinVolume,
        }),
      );
      const ai = await ChangeSourceRepository.recentAiRuns(
        project.projectId,
        since,
      );
      const aiAlerts = ai
        ? detectAiChanges({ projectId: project.projectId, ...ai })
        : [];
      const alerts = [...rankAlerts, ...aiAlerts];
      if (alerts.length) {
        await AlertService.raise({
          projectId: project.projectId,
          organizationId: project.organizationId,
          alerts,
        });
      }
    } catch (error) {
      console.warn(
        `[alerts] change watch failed for ${project.projectId}`,
        error,
      );
    }
  }
}

import { ContentRepository } from "@/server/features/content/repositories/ContentRepository";

/** The project's "pause all autopilot" switch covers every scheduled job. */
export async function isProjectPaused(projectId: string): Promise<boolean> {
  const settings = await ContentRepository.getSettings(projectId);
  return settings?.paused === true;
}

import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { CmsService } from "@/server/features/cms/services/CmsService";
import { IndexNowService } from "@/server/features/indexnow/services/IndexNowService";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import {
  ContentRepository,
  type ContentItemRow,
} from "../repositories/ContentRepository";

// Keeps content items in step with their posts in the CMS, and starts
// tracking a post once it is live.

/** After a post goes live: tell search engines and start tracking it. */
async function afterPublish(item: ContentItemRow, url: string | null) {
  const scope = {
    projectId: item.projectId,
    organizationId: item.organizationId,
  };
  if (url) {
    await IndexNowService.submitUrls(scope, [url]).catch((error: unknown) =>
      console.warn("[content] IndexNow submit skipped", error),
    );
  }
  try {
    const project = await ProjectRepository.getProjectForOrganization(
      item.projectId,
      item.organizationId,
    );
    const [config] = await RankTrackingService.getConfigs(
      item.projectId,
      project?.domain ?? null,
    );
    if (config) {
      await RankTrackingService.addKeywords(
        { configId: config.id, ...scope },
        [item.keyword],
        { kind: "direct_user_action" },
      );
    }
  } catch (error) {
    console.warn("[content] rank tracking add skipped", error);
  }
}

const IN_CMS: ContentItemRow["status"][] = [
  "in_cms_draft",
  "approved",
  "scheduled",
];

type LoadedCms = NonNullable<Awaited<ReturnType<typeof CmsService.adapterFor>>>;

async function syncItem(loaded: LoadedCms, item: ContentItemRow, now: Date) {
  const postId = item.cmsPostId!;
  const webflow = loaded.row.provider === "webflow";
  const due = item.scheduledFor !== null && new Date(item.scheduledFor) <= now;
  if (webflow && item.status === "scheduled" && due) {
    await loaded.adapter.publish(postId);
  }
  const remote = await loaded.adapter.getStatus(postId);
  if (remote.status === "published") {
    const url = remote.url ?? item.cmsUrl;
    const moved = await ContentRepository.transition(item.id, IN_CMS, {
      status: "published",
      publishedAt: now.toISOString(),
      cmsUrl: url,
    });
    if (moved) await afterPublish(item, url);
    return;
  }
  if (remote.status === "missing") {
    await ContentRepository.transition(item.id, IN_CMS, {
      status: "rejected",
      rejectionReason: "Deleted in the CMS",
    });
    return;
  }
  if (remote.status === "scheduled" && item.status === "in_cms_draft") {
    await ContentRepository.transition(item.id, ["in_cms_draft"], {
      status: "scheduled",
    });
    return;
  }
  if (remote.status === "draft" && item.status === "scheduled" && !webflow) {
    await ContentRepository.transition(item.id, ["scheduled"], {
      status: "in_cms_draft",
      scheduledFor: null,
    });
    await AlertService.raise({
      projectId: item.projectId,
      organizationId: item.organizationId,
      alerts: [
        {
          type: "cms_out_of_sync",
          severity: "warning",
          title: `Unscheduled in the CMS: ${item.title ?? item.keyword}`,
          body: "Someone moved it back to draft in the CMS. Approve it again to reschedule.",
          link: `/p/${item.projectId}/autopilot`,
          dedupeKey: `unscheduled:${item.id}:${item.scheduledFor}`,
        },
      ],
    });
  }
}

/**
 * Brings each post in the CMS up to date with what happened there: published
 * (by its schedule or by hand), deleted, or unscheduled. Also publishes
 * Webflow posts whose slot has come.
 */
export async function syncCmsItems(now: Date) {
  const items = await ContentRepository.listInCms(100);
  const byProject = new Map<string, ContentItemRow[]>();
  for (const item of items) {
    byProject.set(item.projectId, [
      ...(byProject.get(item.projectId) ?? []),
      item,
    ]);
  }
  for (const [projectId, projectItems] of byProject) {
    const loaded = await CmsService.adapterFor(projectId).catch(() => null);
    if (!loaded) continue;
    for (const item of projectItems) {
      await syncItem(loaded, item, now).catch((error: unknown) =>
        console.warn(`[content] CMS sync failed for item ${item.id}`, error),
      );
    }
  }
}

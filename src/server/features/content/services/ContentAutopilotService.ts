import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { getProjectContext } from "@/server/features/project-context/services/ProjectContextService";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { CmsService } from "@/server/features/cms/services/CmsService";
import { AutopilotStateRepository } from "@/server/features/autopilot/repositories/AutopilotStateRepository";
import { hasOrgPermission } from "@/lib/org-permissions";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { getOpenRouterAccess } from "@/server/lib/openrouter";
import { getWorkersEnv } from "@/server/lib/runtime-env";
import {
  ContentRepository,
  type ContentItemRow,
} from "../repositories/ContentRepository";
import { isValidTimeZone, monthStart, nextPublishSlot } from "./schedule";
import { costTracking } from "./writer";
import { syncCmsItems } from "./cmsSync";

interface Scope {
  projectId: string;
  organizationId: string;
}

export const MAX_POSTS_PER_WEEK = 7;

export interface ReadinessCheck {
  id:
    | "website"
    | "writing_preferences"
    | "positioning"
    | "author"
    | "cms"
    | "model"
    | "cost"
    | "slack";
  ok: boolean;
  required: boolean;
  label: string;
}

/** What has to be in place before the autopilot may write for a project. */
async function readiness(scope: Scope): Promise<ReadinessCheck[]> {
  const [project, context, settings, cms, channel, tracking, env] =
    await Promise.all([
      ProjectRepository.getProjectForOrganization(
        scope.projectId,
        scope.organizationId,
      ),
      getProjectContext(scope.projectId),
      ContentRepository.getSettings(scope.projectId),
      CmsService.getView(scope.projectId),
      AlertService.getChannelView(scope.projectId),
      costTracking(),
      getWorkersEnv(),
    ]);
  const has = (key: string) =>
    context.sections.some(
      (section) => section.key === key && section.content.trim(),
    );
  return [
    {
      id: "website",
      ok: Boolean(project?.domain),
      required: true,
      label: "The project has a website",
    },
    {
      id: "writing_preferences",
      ok: has("writing_preferences"),
      required: true,
      label: "Writing preferences describe the brand voice",
    },
    {
      id: "positioning",
      ok: has("positioning"),
      required: true,
      label: "Positioning says what the brand stands for",
    },
    {
      id: "author",
      ok: Boolean(settings?.authorName?.trim() && settings.authorBio?.trim()),
      required: true,
      label: "A real author name and short bio for the byline",
    },
    {
      id: "cms",
      ok: Boolean(cms && !cms.lastVerifyError),
      required: true,
      label: "A CMS is connected and verified",
    },
    {
      id: "model",
      ok: Boolean(getOpenRouterAccess(env ?? {})),
      required: true,
      label: "OPENROUTER_API_KEY is set for writing",
    },
    {
      id: "cost",
      ok: tracking.mode !== "unknown",
      required: true,
      label:
        "Model spend can be measured (OpenRouter, or CONTENT_PRICE_PER_MTOK)",
    },
    {
      id: "slack",
      ok: Boolean(channel && !channel.disabledReason),
      required: false,
      label: "Slack alerts, so you hear when a draft is ready",
    },
  ];
}

export interface AutopilotSettingsInput {
  enabled?: boolean;
  paused?: boolean;
  postsPerWeek?: number;
  timezone?: string;
  publishHour?: number;
  monthlyBudgetUsd?: number;
  authorName?: string | null;
  authorBio?: string | null;
  useSavedKeywords?: boolean;
  useSearchConsole?: boolean;
  useAiPrompts?: boolean;
}

/**
 * Saves the settings. Turning the autopilot on checks readiness first and
 * schedules the first draft for the next scheduler tick.
 */
async function saveSettings(scope: Scope, input: AutopilotSettingsInput) {
  if (input.postsPerWeek !== undefined) {
    if (
      !Number.isInteger(input.postsPerWeek) ||
      input.postsPerWeek < 1 ||
      input.postsPerWeek > MAX_POSTS_PER_WEEK
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Posts per week must be 1 to ${MAX_POSTS_PER_WEEK}.`,
      );
    }
  }
  if (input.timezone !== undefined && !isValidTimeZone(input.timezone)) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Unknown timezone "${input.timezone}". Use a name like Europe/Berlin.`,
    );
  }
  if (
    input.publishHour !== undefined &&
    (input.publishHour < 0 || input.publishHour > 23)
  ) {
    throw new AppError("VALIDATION_ERROR", "The publish hour must be 0 to 23.");
  }
  if (input.monthlyBudgetUsd !== undefined && input.monthlyBudgetUsd < 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The monthly budget can't be negative.",
    );
  }
  const current = await ContentRepository.getSettings(scope.projectId);
  const turningOn = input.enabled === true && !current?.enabled;
  const saved = await ContentRepository.upsertSettings({
    ...scope,
    settings: {
      ...input,
      ...(turningOn ? { nextRunAt: new Date().toISOString() } : {}),
    },
  });
  if (turningOn) {
    const missing = (await readiness(scope)).filter(
      (check) => check.required && !check.ok,
    );
    if (missing.length) {
      await ContentRepository.upsertSettings({
        ...scope,
        settings: { enabled: false, nextRunAt: null },
      });
      throw new AppError(
        "VALIDATION_ERROR",
        `Before the autopilot can write: ${missing.map((check) => check.label.toLowerCase()).join("; ")}.`,
      );
    }
  }
  return saved;
}

/** Owners and admins decide what goes live; members can look. */
export function assertCanDecide(role: string) {
  if (!hasOrgPermission(role, { integration: ["manage"] })) {
    throw new AppError(
      "FORBIDDEN",
      "Only owners and admins can approve or reject drafts.",
    );
  }
}

async function loadItem(scope: Scope, itemId: string): Promise<ContentItemRow> {
  const item = await ContentRepository.getItem(itemId, scope.projectId);
  if (!item || item.organizationId !== scope.organizationId)
    throw new AppError("NOT_FOUND");
  return item;
}

/**
 * Schedules an approved draft in its slot. Only the post's status and date
 * change in the CMS, never its content, so edits made there are kept.
 */
async function approve(
  scope: Scope & { userId: string; role: string },
  itemId: string,
  publishAt?: Date,
) {
  assertCanDecide(scope.role);
  const item = await loadItem(scope, itemId);
  if (item.status !== "in_cms_draft" || !item.cmsPostId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only a draft waiting in the CMS can be approved.",
    );
  }
  const [settings, loaded, scheduled] = await Promise.all([
    ContentRepository.getSettings(scope.projectId),
    CmsService.adapterFor(scope.projectId),
    ContentRepository.listItems(scope.projectId, {
      statuses: ["scheduled"],
      limit: 100,
    }),
  ]);
  if (!loaded)
    throw new AppError(
      "VALIDATION_ERROR",
      "Connect the CMS again before approving.",
    );
  const slot =
    publishAt ??
    nextPublishSlot({
      now: new Date(),
      timeZone: settings?.timezone ?? "UTC",
      publishHour: settings?.publishHour ?? 9,
      postsPerWeek: settings?.postsPerWeek ?? 2,
      taken: scheduled
        .map((row) => row.scheduledFor)
        .filter((value): value is string => Boolean(value))
        .map((value) => new Date(value)),
    });
  if (
    !(await ContentRepository.transition(itemId, ["in_cms_draft"], {
      status: "approved",
      decidedByUserId: scope.userId,
      scheduledFor: slot.toISOString(),
    }))
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This draft changed meanwhile. Reload and try again.",
    );
  }
  try {
    // Webflow can't schedule; the scheduler publishes it when the slot comes.
    if (loaded.row.provider !== "webflow") {
      await loaded.adapter.schedule(item.cmsPostId, slot);
    }
  } catch (error) {
    await ContentRepository.transition(itemId, ["approved"], {
      status: "in_cms_draft",
      scheduledFor: null,
      decidedByUserId: null,
    });
    throw new AppError(
      "VALIDATION_ERROR",
      `The CMS didn't accept the schedule: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  await ContentRepository.transition(itemId, ["approved"], {
    status: "scheduled",
  });
  return { scheduledFor: slot.toISOString() };
}

/** Rejects a draft. The post stays in the CMS as a draft for reference. */
async function reject(
  scope: Scope & { userId: string; role: string },
  itemId: string,
  reason: string,
) {
  assertCanDecide(scope.role);
  await loadItem(scope, itemId);
  const ok = await ContentRepository.transition(
    itemId,
    ["drafted", "in_cms_draft", "failed"],
    {
      status: "rejected",
      rejectionReason: reason.trim() || "Rejected",
      decidedByUserId: scope.userId,
    },
  );
  if (!ok)
    throw new AppError(
      "VALIDATION_ERROR",
      "Only a draft waiting for review can be rejected.",
    );
}

/** Everything the status card and the agent need in one read. */
async function getStatus(scope: Scope) {
  const now = new Date();
  const [settings, state, items, spent, checks, cms] = await Promise.all([
    ContentRepository.getSettings(scope.projectId),
    AutopilotStateRepository.get(),
    ContentRepository.listItems(scope.projectId, { limit: 200 }),
    ContentRepository.costSince(scope.projectId, monthStart(now).toISOString()),
    readiness(scope),
    CmsService.getView(scope.projectId),
  ]);
  const counts: Record<string, number> = {};
  for (const item of items)
    counts[item.status] = (counts[item.status] ?? 0) + 1;
  const lastTickAt = state?.lastTickAt ?? null;
  const stale =
    !lastTickAt || now.getTime() - new Date(lastTickAt).getTime() > 30 * 60_000;
  return {
    disabledByOperator: Boolean(
      await getOptionalEnvValue("AUTOPILOT_DISABLED"),
    ),
    lastTickAt,
    schedulerStale: stale,
    settings,
    cms,
    spentThisMonthUsd: Math.round(spent * 100) / 100,
    counts,
    readiness: checks,
  };
}

export const ContentAutopilotService = {
  readiness,
  saveSettings,
  approve,
  reject,
  syncCmsItems,
  getStatus,
  getItem: loadItem,
  listItems: (projectId: string, limit = 50) =>
    ContentRepository.listItems(projectId, { limit }),
  listSources: ContentRepository.listSources,
};

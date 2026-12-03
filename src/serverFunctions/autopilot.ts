import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import {
  CmsService,
  cmsConnectInputSchema,
} from "@/server/features/cms/services/CmsService";
import {
  ContentAutopilotService,
  MAX_POSTS_PER_WEEK,
} from "@/server/features/content/services/ContentAutopilotService";
import { startContentRunNow } from "@/server/features/autopilot/services/autopilotTick";
import { ScheduleSettingsService } from "@/server/features/autopilot/services/ScheduleSettingsService";
import { asAppError } from "@/server/lib/errors";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectScoped = z.object({ projectId: z.string().min(1) });

const USER_FACING_CODES = new Set([
  "VALIDATION_ERROR",
  "FORBIDDEN",
  "NOT_FOUND",
]);

/**
 * Expected failures come back as values so their message reaches the page:
 * the error middleware sends thrown errors to the browser as bare codes.
 * These messages are written for the user and carry no internal detail.
 */
async function userFacing<T>(
  run: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    const appError = asAppError(error);
    if (
      appError &&
      USER_FACING_CODES.has(appError.code) &&
      appError.message !== appError.code
    ) {
      return { ok: false, error: appError.message };
    }
    throw error;
  }
}
const gateChecksSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    status: z.enum(["pass", "warn", "fail"]),
    detail: z.string(),
  }),
);
const MANAGE = { integration: ["manage" as const] };

export const getAutopilotOverview = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(async ({ context }) => {
    const scope = {
      projectId: context.projectId,
      organizationId: context.organizationId,
    };
    const [status, slack, events] = await Promise.all([
      ContentAutopilotService.getStatus(scope),
      AlertService.getChannelView(context.projectId),
      AlertService.listEvents(context.projectId, 20),
    ]);
    return {
      ...status,
      slack,
      events,
      canManage: hasOrgPermission(context.role, MANAGE),
    };
  });

export const listContentQueue = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(async ({ context }) => {
    const items = await ContentAutopilotService.listItems(
      context.projectId,
      50,
    );
    return Promise.all(
      items.map(async ({ draftHtml: _html, gateReport, ...item }) => ({
        ...item,
        gateChecks: gateReport
          ? gateChecksSchema.parse(JSON.parse(gateReport))
          : [],
        sources: (await ContentAutopilotService.listSources(item.id)).map(
          (source) => ({
            url: source.url,
            title: source.title,
            kind: source.kind,
          }),
        ),
      })),
    );
  });

export const saveAutopilotSettings = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScoped.extend({
      enabled: z.boolean().optional(),
      paused: z.boolean().optional(),
      postsPerWeek: z.number().int().min(1).max(MAX_POSTS_PER_WEEK).optional(),
      timezone: z.string().min(1).max(64).optional(),
      publishHour: z.number().int().min(0).max(23).optional(),
      monthlyBudgetUsd: z.number().min(0).max(10_000).optional(),
      authorName: z.string().max(120).nullable().optional(),
      authorBio: z.string().max(600).nullable().optional(),
      useSavedKeywords: z.boolean().optional(),
      useSearchConsole: z.boolean().optional(),
      useAiPrompts: z.boolean().optional(),
    }),
  )
  .handler(({ data, context }) =>
    userFacing(async () => {
      requireOrgPermission(context, MANAGE);
      const { projectId: _projectId, ...settings } = data;
      await ContentAutopilotService.saveSettings(
        {
          projectId: context.projectId,
          organizationId: context.organizationId,
        },
        settings,
      );
      return { ok: true };
    }),
  );

export const runAutopilotNow = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(({ context }) =>
    userFacing(async () => {
      requireOrgPermission(context, MANAGE);
      await startContentRunNow({
        projectId: context.projectId,
        organizationId: context.organizationId,
      });
      return { ok: true };
    }),
  );

export const approveContentItem = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScoped.extend({
      itemId: z.string().min(1),
      publishAt: z.string().datetime().optional(),
    }),
  )
  .handler(({ data, context }) =>
    userFacing(() =>
      ContentAutopilotService.approve(
        {
          projectId: context.projectId,
          organizationId: context.organizationId,
          userId: context.userId,
          role: context.role,
        },
        data.itemId,
        data.publishAt ? new Date(data.publishAt) : undefined,
      ),
    ),
  );

export const rejectContentItem = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScoped.extend({
      itemId: z.string().min(1),
      reason: z.string().max(500),
    }),
  )
  .handler(({ data, context }) =>
    userFacing(async () => {
      await ContentAutopilotService.reject(
        {
          projectId: context.projectId,
          organizationId: context.organizationId,
          userId: context.userId,
          role: context.role,
        },
        data.itemId,
        data.reason,
      );
      return { ok: true };
    }),
  );

export const connectCms = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped.extend({ connection: cmsConnectInputSchema }))
  .handler(({ data, context }) =>
    userFacing(async () => {
      requireOrgPermission(context, MANAGE);
      return CmsService.connect({
        projectId: context.projectId,
        organizationId: context.organizationId,
        userId: context.userId,
        connection: data.connection,
      });
    }),
  );

export const reverifyCms = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(async ({ context }) => {
    requireOrgPermission(context, MANAGE);
    return CmsService.reverify(context.projectId);
  });

export const disconnectCms = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(async ({ context }) => {
    requireOrgPermission(context, MANAGE);
    await CmsService.disconnect(context.projectId);
    return { ok: true };
  });

export const saveSlackChannel = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped.extend({ webhookUrl: z.string().min(1).max(500) }))
  .handler(({ data, context }) =>
    userFacing(async () => {
      requireOrgPermission(context, MANAGE);
      await AlertService.saveChannel({
        projectId: context.projectId,
        organizationId: context.organizationId,
        slackWebhookUrl: data.webhookUrl,
      });
      return { ok: true };
    }),
  );

export const updateAlertSettings = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScoped.extend({
      enabled: z.boolean().optional(),
      notifyContent: z.boolean().optional(),
      notifyHealth: z.boolean().optional(),
      notifyRank: z.boolean().optional(),
      notifyAi: z.boolean().optional(),
      notifyBacklinks: z.boolean().optional(),
      notifyAudit: z.boolean().optional(),
      weeklyDigest: z.boolean().optional(),
      rankDropThreshold: z.number().int().min(1).max(50).optional(),
      rankMinVolume: z.number().int().min(0).max(1_000_000).optional(),
      dailyCap: z.number().int().min(1).max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, MANAGE);
    const { projectId: _projectId, ...settings } = data;
    await AlertService.updateSettings(context.projectId, settings);
    return { ok: true };
  });

export const removeSlackChannel = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(async ({ context }) => {
    requireOrgPermission(context, MANAGE);
    await AlertService.deleteChannel(context.projectId);
    return { ok: true };
  });

export const getAutopilotSchedules = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScoped)
  .handler(async ({ context }) =>
    ScheduleSettingsService.getSchedules(context.projectId),
  );

export const saveAuditSchedule = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScoped.extend({
      enabled: z.boolean(),
      interval: z.enum(["weekly", "monthly"]).optional(),
      maxPages: z.number().int().min(10).max(1000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, MANAGE);
    await ScheduleSettingsService.setAuditSchedule(
      { projectId: context.projectId, organizationId: context.organizationId },
      data,
    );
    return { ok: true };
  });

export const saveBacklinkMonitoring = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScoped.extend({ enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, MANAGE);
    await ScheduleSettingsService.setBacklinkMonitoring(
      { projectId: context.projectId, organizationId: context.organizationId },
      data,
    );
    return { ok: true };
  });

import { z } from "zod";
import { ScheduleSettingsService } from "@/server/features/autopilot/services/ScheduleSettingsService";
import { assertCanDecide } from "@/server/features/content/services/ContentAutopilotService";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta } from "@/server/mcp/context";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

// geo-autopilot: recurring site audits and weekly backlink monitoring.

export const setAuditScheduleTool = {
  name: "set_audit_schedule",
  config: {
    title: "Set audit schedule",
    description:
      "Run a site audit every week or month, and get an alert when new critical issues appear compared with the previous audit. Turning it on runs the first audit within minutes. Audits crawl the site (no DataForSEO cost except optional Lighthouse). Owners and admins only.",
    inputSchema: {
      projectId: projectIdSchema,
      enabled: z.boolean(),
      interval: z.enum(["weekly", "monthly"]).optional(),
      maxPages: z
        .number()
        .int()
        .min(10)
        .max(1000)
        .optional()
        .describe("Pages per audit, default 100."),
    },
    outputSchema: z.looseObject({
      enabled: z.boolean(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (
      args: {
        projectId: string;
        enabled: boolean;
        interval?: "weekly" | "monthly";
        maxPages?: number;
      },
      context,
    ) => {
      assertCanDecide(context.auth.role ?? "member");
      const schedule = await ScheduleSettingsService.setAuditSchedule(
        {
          projectId: args.projectId,
          organizationId: context.auth.organizationId,
        },
        args,
      );
      return mcpResponse({
        text: args.enabled
          ? `Audits run ${schedule?.interval ?? "weekly"}, up to ${schedule?.maxPages ?? 100} pages. The first starts within minutes.`
          : "Scheduled audits are off.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { ...schedule, enabled: args.enabled },
      });
    },
  ),
};

export const setBacklinkMonitoringTool = {
  name: "set_backlink_monitoring",
  config: {
    title: "Set backlink monitoring",
    description:
      "Check the site's referring domains every week and alert on domains gained or lost. Costs about 0.02 to 0.05 USD a week on DataForSEO; some DataForSEO accounts need the Backlinks API activated first. The first run records a baseline without alerts. Owners and admins only.",
    inputSchema: { projectId: projectIdSchema, enabled: z.boolean() },
    outputSchema: z.looseObject({
      enabled: z.boolean(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: { projectId: string; enabled: boolean }, context) => {
      assertCanDecide(context.auth.role ?? "member");
      const monitor = await ScheduleSettingsService.setBacklinkMonitoring(
        {
          projectId: args.projectId,
          organizationId: context.auth.organizationId,
        },
        args,
      );
      return mcpResponse({
        text: args.enabled
          ? "Backlink monitoring is on. The first check records a baseline; changes alert from the second week."
          : "Backlink monitoring is off.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { ...monitor, enabled: args.enabled },
      });
    },
  ),
};

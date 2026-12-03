import { z } from "zod";
import { ContentAutopilotService } from "@/server/features/content/services/ContentAutopilotService";
import { startContentRunNow } from "@/server/features/autopilot/services/autopilotTick";
import { assertCanDecide } from "@/server/features/content/services/ContentAutopilotService";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta } from "@/server/mcp/context";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

// geo-autopilot tools for the content loop: status, the review queue,
// decisions on drafts, and the autopilot's settings.

const projectOnly = { projectId: projectIdSchema } as const;
const itemInput = {
  projectId: projectIdSchema,
  itemId: z
    .string()
    .min(1)
    .describe("Content item id from list_content_items."),
} as const;

const DRAFT_PREVIEW_CHARS = 6_000;

function scopeOf(
  context: { auth: { organizationId: string; userId?: string; role?: string } },
  projectId: string,
) {
  return {
    projectId,
    organizationId: context.auth.organizationId,
    userId: context.auth.userId ?? "mcp",
    role: context.auth.role ?? "member",
  };
}

export const getAutopilotStatusTool = {
  name: "get_autopilot_status",
  config: {
    title: "Get autopilot status",
    description:
      "The content autopilot's state for a project: on or off, the last scheduler run (stale means nothing new is written), spend this month, drafts by status, the next run, why the last run was skipped, the connected CMS and what it accepts, and a readiness checklist. Call this before changing settings or turning the autopilot on. Uses no credits.",
    inputSchema: projectOnly,
    outputSchema: z.looseObject({
      projectId: z.string(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: { projectId: string }, context) => {
    const status = await ContentAutopilotService.getStatus(
      scopeOf(context, args.projectId),
    );
    const missing = status.readiness.filter(
      (check) => check.required && !check.ok,
    );
    return mcpResponse({
      text: [
        `Autopilot is ${status.settings?.enabled ? (status.settings.paused ? "paused" : "on") : "off"}.`,
        status.schedulerStale
          ? "Warning: the scheduler hasn't run in over 30 minutes."
          : `Scheduler last ran at ${status.lastTickAt}.`,
        `Spent ${status.spentThisMonthUsd} USD this month.`,
        `Drafts by status: ${JSON.stringify(status.counts)}.`,
        status.settings?.lastSkipReason
          ? `Last skip: ${status.settings.lastSkipReason}`
          : "",
        missing.length
          ? `Not ready: ${missing.map((check) => check.label).join("; ")}.`
          : "Ready to run.",
      ]
        .filter(Boolean)
        .join("\n"),
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/autopilot`,
      ),
      structuredContent: { projectId: args.projectId, ...status },
    });
  }),
};

export const listContentItemsTool = {
  name: "list_content_items",
  config: {
    title: "List content items",
    description:
      "The autopilot's posts for a project, newest first: keyword, why it was picked, status (in_cms_draft means waiting for review), quality gate results, publish slot and cost. Uses no credits.",
    inputSchema: {
      ...projectOnly,
      status: z
        .enum([
          "queued",
          "researching",
          "drafted",
          "in_cms_draft",
          "approved",
          "scheduled",
          "published",
          "rejected",
          "failed",
        ])
        .optional()
        .describe(
          "Only items with this status. in_cms_draft lists drafts waiting for review.",
        ),
    },
    outputSchema: z.looseObject({
      items: z.array(z.looseObject({ id: z.string() })),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: { projectId: string; status?: string }, context) => {
      const all = await ContentAutopilotService.listItems(args.projectId, 100);
      const items = all
        .filter((item) => !args.status || item.status === args.status)
        .map(({ draftHtml: _html, briefMd: _brief, ...item }) => item);
      return mcpResponse({
        text: items.length
          ? items
              .map(
                (item) =>
                  `- ${item.id} [${item.status}] ${item.title ?? item.keyword}: ${item.reason}`,
              )
              .join("\n")
          : "No content items yet.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { items },
      });
    },
  ),
};

export const getContentItemTool = {
  name: "get_content_item",
  config: {
    title: "Get content item",
    description:
      "One autopilot draft in full: brief, title, meta description, the draft HTML (truncated if long), every quality gate check, and the research sources it may cite. Read this before approving or rejecting. Uses no credits.",
    inputSchema: itemInput,
    outputSchema: z.looseObject({
      id: z.string(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: { projectId: string; itemId: string }, context) => {
      const item = await ContentAutopilotService.getItem(
        scopeOf(context, args.projectId),
        args.itemId,
      );
      const sources = await ContentAutopilotService.listSources(item.id);
      const html = item.draftHtml ?? "";
      return mcpResponse({
        text: [
          `${item.title ?? item.keyword} [${item.status}]`,
          `Why: ${item.reason}`,
          item.briefMd ? `Brief:\n${item.briefMd}` : "",
          item.gateReport ? `Quality gate: ${item.gateReport}` : "",
          `Sources:\n${sources.map((source) => `- ${source.url}`).join("\n")}`,
          html
            ? `Draft:\n${html.slice(0, DRAFT_PREVIEW_CHARS)}${html.length > DRAFT_PREVIEW_CHARS ? "\n[truncated]" : ""}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { ...item, sources },
      });
    },
  ),
};

export const approveContentItemTool = {
  name: "approve_content_item",
  config: {
    title: "Approve content item",
    description:
      "Approve a draft waiting in the CMS (status in_cms_draft) so it publishes at its slot. This only schedules the post in the CMS; it never changes the content, so edits made there are kept. Owners and admins only. Ask the user to confirm before calling. Uses no credits.",
    inputSchema: {
      ...itemInput,
      publishAt: z
        .string()
        .datetime()
        .optional()
        .describe(
          "ISO time to publish at. Omit for the next slot in the project's cadence.",
        ),
    },
    outputSchema: z.looseObject({
      itemId: z.string(),
      scheduledFor: z.string(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (
      args: { projectId: string; itemId: string; publishAt?: string },
      context,
    ) => {
      const result = await ContentAutopilotService.approve(
        scopeOf(context, args.projectId),
        args.itemId,
        args.publishAt ? new Date(args.publishAt) : undefined,
      );
      return mcpResponse({
        text: `Approved. It is scheduled in the CMS for ${result.scheduledFor}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: {
          itemId: args.itemId,
          scheduledFor: result.scheduledFor,
        },
      });
    },
  ),
};

export const rejectContentItemTool = {
  name: "reject_content_item",
  config: {
    title: "Reject content item",
    description:
      "Reject a draft with a short reason. The post stays in the CMS as a draft for reference, and the topic is not written again. Owners and admins only. Uses no credits.",
    inputSchema: {
      ...itemInput,
      reason: z.string().min(1).max(500).describe("Why, in one sentence."),
    },
    outputSchema: z.looseObject({
      itemId: z.string(),
      rejected: z.literal(true),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: true,
    },
  },
  handler: withMcpProjectAuth(
    async (
      args: { projectId: string; itemId: string; reason: string },
      context,
    ) => {
      await ContentAutopilotService.reject(
        scopeOf(context, args.projectId),
        args.itemId,
        args.reason,
      );
      return mcpResponse({
        text: "Rejected.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { itemId: args.itemId, rejected: true as const },
      });
    },
  ),
};

export const setContentAutopilotTool = {
  name: "set_content_autopilot",
  config: {
    title: "Set content autopilot",
    description:
      "Change the content autopilot's settings or turn it on or off. Turning it on fails with a list of what is missing until the project is ready (see get_autopilot_status). Show the user the cadence and monthly budget and get their confirmation first. Owners and admins only. Uses no credits by itself; each draft costs model and DataForSEO spend within the budget.",
    inputSchema: {
      ...projectOnly,
      enabled: z.boolean().optional(),
      paused: z
        .boolean()
        .optional()
        .describe("Pause every autopilot job for this project."),
      postsPerWeek: z.number().int().min(1).max(7).optional(),
      timezone: z
        .string()
        .optional()
        .describe("IANA name, e.g. Europe/Berlin."),
      publishHour: z.number().int().min(0).max(23).optional(),
      monthlyBudgetUsd: z.number().min(0).max(10_000).optional(),
      authorName: z.string().max(120).optional(),
      authorBio: z.string().max(600).optional(),
      useSavedKeywords: z.boolean().optional(),
      useSearchConsole: z.boolean().optional(),
      useAiPrompts: z.boolean().optional(),
      writeOneNow: z
        .boolean()
        .optional()
        .describe("Start one draft right away, outside the schedule."),
    },
    outputSchema: z.looseObject({
      saved: z.literal(true),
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
      args: { projectId: string; writeOneNow?: boolean } & Record<
        string,
        unknown
      >,
      context,
    ) => {
      const scope = scopeOf(context, args.projectId);
      assertCanDecide(scope.role);
      const { projectId: _projectId, writeOneNow, ...settings } = args;
      await ContentAutopilotService.saveSettings(scope, settings);
      if (writeOneNow) await startContentRunNow(scope);
      return mcpResponse({
        text: writeOneNow ? "Saved. One draft is being written now." : "Saved.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { saved: true as const },
      });
    },
  ),
};

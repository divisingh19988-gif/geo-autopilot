import { z } from "zod";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import {
  CmsService,
  cmsConnectInputSchema,
} from "@/server/features/cms/services/CmsService";
import { assertCanDecide } from "@/server/features/content/services/ContentAutopilotService";
import { mcpResponse } from "@/server/mcp/formatters";
import { buildProjectMeta } from "@/server/mcp/context";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";

// geo-autopilot setup tools: the CMS the drafts go to, the Slack channel
// alerts go to, and the feed of changes the autopilot noticed.

const projectOnly = { projectId: projectIdSchema } as const;

export const connectCmsTool = {
  name: "connect_cms",
  config: {
    title: "Connect CMS",
    description:
      "Connect the WordPress, Ghost or Webflow site the autopilot writes drafts into. The credentials are checked against the CMS first, then stored encrypted; the reply says what the account can accept (schema markup, SEO meta description, tables). Credentials are secrets: ask the user to paste them and never repeat them back. WordPress needs an application password (Users, Profile), Ghost an Admin API key from a custom integration, Webflow an API token plus the site and blog collection ids. Owners and admins only. Uses no credits.",
    inputSchema: { ...projectOnly, connection: cmsConnectInputSchema },
    outputSchema: z.looseObject({
      connected: z.literal(true),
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
        connection: z.infer<typeof cmsConnectInputSchema>;
      },
      context,
    ) => {
      assertCanDecide(context.auth.role ?? "member");
      const { capabilities } = await CmsService.connect({
        projectId: args.projectId,
        organizationId: context.auth.organizationId,
        userId: context.auth.userId ?? "mcp",
        connection: args.connection,
      });
      return mcpResponse({
        text: [
          `Connected as ${capabilities.accountLabel}.`,
          ...capabilities.notes,
        ].join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { connected: true as const, ...capabilities },
      });
    },
  ),
};

export const getCmsConnectionTool = {
  name: "get_cms_connection",
  config: {
    title: "Get CMS connection",
    description:
      "The project's connected CMS without its credentials: provider, address, what it accepts, when it was last verified, and the last error. Uses no credits.",
    inputSchema: projectOnly,
    outputSchema: z.looseObject({
      connected: z.boolean(),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(async (args: { projectId: string }, context) => {
    const view = await CmsService.getView(args.projectId);
    return mcpResponse({
      text: view
        ? `${view.provider} at ${view.baseUrl}. Schema: ${view.supportsSchema ? "yes" : "no"}. Meta description: ${view.supportsMeta ? "yes" : "no"}.${view.lastVerifyError ? ` Last error: ${view.lastVerifyError}` : ""}`
        : "No CMS is connected.",
      meta: buildProjectMeta(
        context,
        args.projectId,
        `/p/${args.projectId}/autopilot`,
      ),
      structuredContent: { connected: Boolean(view), ...view },
    });
  }),
};

export const setAlertChannelTool = {
  name: "set_alert_channel",
  config: {
    title: "Set alert channel",
    description:
      "Send this project's autopilot alerts to a Slack incoming webhook (https://hooks.slack.com/services/...), or change which alerts are sent. Saving a webhook sends a test message first. The webhook URL is a secret: never repeat it back. Owners and admins only. Uses no credits.",
    inputSchema: {
      ...projectOnly,
      webhookUrl: z
        .string()
        .optional()
        .describe("New Slack incoming webhook URL."),
      notifyContent: z.boolean().optional(),
      notifyHealth: z.boolean().optional(),
      notifyRank: z.boolean().optional(),
      notifyAi: z.boolean().optional(),
      notifyBacklinks: z.boolean().optional(),
      notifyAudit: z.boolean().optional(),
      weeklyDigest: z.boolean().optional(),
      dailyCap: z.number().int().min(1).max(200).optional(),
      rankDropThreshold: z.number().int().min(1).max(50).optional(),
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
      args: { projectId: string; webhookUrl?: string } & Record<
        string,
        unknown
      >,
      context,
    ) => {
      assertCanDecide(context.auth.role ?? "member");
      const { projectId, webhookUrl, ...settings } = args;
      if (webhookUrl) {
        await AlertService.saveChannel({
          projectId,
          organizationId: context.auth.organizationId,
          slackWebhookUrl: webhookUrl,
        });
      }
      if (Object.keys(settings).length)
        await AlertService.updateSettings(projectId, settings);
      return mcpResponse({
        text: webhookUrl
          ? "Saved, and a test message was sent to Slack."
          : "Saved.",
        meta: buildProjectMeta(context, projectId, `/p/${projectId}/autopilot`),
        structuredContent: { saved: true as const },
      });
    },
  ),
};

export const getChangeFeedTool = {
  name: "get_change_feed",
  config: {
    title: "Get change feed",
    description:
      "The latest changes the autopilot noticed or raised for a project, newest first: drafts ready, failures, budget, rank drops, AI citations lost or gained, backlinks and audit changes, with whether each reached Slack. Good input for a weekly review. Uses no credits.",
    inputSchema: {
      ...projectOnly,
      limit: z.number().int().min(1).max(100).optional(),
    },
    outputSchema: z.looseObject({
      events: z.array(z.looseObject({ type: z.string() })),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: { projectId: string; limit?: number }, context) => {
      const events = await AlertService.listEvents(
        args.projectId,
        args.limit ?? 30,
      );
      return mcpResponse({
        text: events.length
          ? events
              .map(
                (event) =>
                  `- ${event.createdAt} [${event.severity}] ${event.title}${event.body ? `: ${event.body}` : ""}`,
              )
              .join("\n")
          : "Nothing has changed yet.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          `/p/${args.projectId}/autopilot`,
        ),
        structuredContent: { events },
      });
    },
  ),
};

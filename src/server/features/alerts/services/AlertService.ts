import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { openSecret, sealSecret } from "@/server/features/autopilot/secrets";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { applyDailyCap, composeAlertMessage } from "../compose";
import { isAllowedSlackWebhookUrl, sendSlackMessage } from "../slack";
import { alertGroup, type AlertDraft, type AlertGroup } from "../types";
import {
  AlertRepository,
  type AlertChannelRow,
} from "../repositories/AlertRepository";

const EVENT_RETENTION_DAYS = 180;

const GROUP_SWITCH: Record<AlertGroup, keyof AlertChannelRow> = {
  content: "notifyContent",
  health: "notifyHealth",
  rank: "notifyRank",
  ai: "notifyAi",
  backlinks: "notifyBacklinks",
  audit: "notifyAudit",
};

function startOfUtcDay(now: Date): string {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  ).toISOString();
}

async function appUrl(): Promise<string | null> {
  const url = (await getOptionalEnvValue("BETTER_AUTH_URL"))?.trim();
  return url ? url.replace(/\/+$/, "") : null;
}

/**
 * Records the alerts (the in-app feed keeps every one, even with no Slack)
 * and sends the new ones that this project wants to Slack as one message.
 * A webhook Slack says is gone switches the channel off instead of failing
 * every later run. Never throws for a delivery problem: an alert must not
 * break the job that raised it.
 */
async function raise(input: {
  projectId: string;
  organizationId: string;
  alerts: AlertDraft[];
}): Promise<{ recorded: number; sent: number }> {
  const fresh = [];
  for (const alert of input.alerts) {
    const row = await AlertRepository.insertEvent({
      projectId: input.projectId,
      organizationId: input.organizationId,
      ...alert,
    });
    if (row) fresh.push({ row, alert });
  }
  if (!fresh.length) return { recorded: 0, sent: 0 };

  const channel = await AlertRepository.getChannel(input.projectId);
  if (!channel || !channel.enabled || channel.disabledReason) {
    return { recorded: fresh.length, sent: 0 };
  }
  const wanted = fresh.filter(
    ({ alert }) => channel[GROUP_SWITCH[alertGroup(alert.type)]] === true,
  );
  const sentToday = await AlertRepository.countSentSince(
    input.projectId,
    startOfUtcDay(new Date()),
  );
  const { send } = applyDailyCap(wanted, sentToday, channel.dailyCap);
  if (!send.length) return { recorded: fresh.length, sent: 0 };

  try {
    const project = await ProjectRepository.getProjectForOrganization(
      input.projectId,
      input.organizationId,
    );
    const payload = composeAlertMessage({
      projectName: project?.name ?? "geo-autopilot",
      appUrl: await appUrl(),
      alerts: send.map(({ alert }) => alert),
    });
    const result = await sendSlackMessage(
      await openSecret(channel.slackWebhookUrl),
      payload,
      fetch,
    );
    const ids = send.map(({ row }) => row.id);
    if (result.ok) {
      await AlertRepository.markEvents(ids, {
        sentAt: new Date().toISOString(),
      });
      return { recorded: fresh.length, sent: send.length };
    }
    await AlertRepository.markEvents(ids, { sendError: result.reason });
    if (result.gone) {
      await AlertRepository.disableChannel(
        input.projectId,
        `Slack says this webhook no longer exists (${result.reason}). Add a new one.`,
      );
    }
  } catch (error) {
    console.error("[alerts] Slack delivery failed", error);
  }
  return { recorded: fresh.length, sent: 0 };
}

async function saveChannel(input: {
  projectId: string;
  organizationId: string;
  slackWebhookUrl: string;
}) {
  const url = input.slackWebhookUrl.trim();
  if (!isAllowedSlackWebhookUrl(url)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Use a Slack incoming webhook URL that starts with https://hooks.slack.com/services/.",
    );
  }
  const result = await sendSlackMessage(
    url,
    {
      text: "geo-autopilot is connected. Alerts for this project will arrive here.",
      blocks: [],
    },
    fetch,
  );
  if (!result.ok) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Slack didn't accept a test message (${result.reason}). Check the webhook URL.`,
    );
  }
  await AlertRepository.upsertChannel({
    projectId: input.projectId,
    organizationId: input.organizationId,
    slackWebhookUrl: await sealSecret(url),
    settings: {},
  });
}

/** The channel without its secret, for the settings screen and MCP. */
async function getChannelView(projectId: string) {
  const channel = await AlertRepository.getChannel(projectId);
  if (!channel) return null;
  const { slackWebhookUrl: _secret, ...rest } = channel;
  return { ...rest, connected: true };
}

async function pruneOldEvents(now: Date) {
  const before = new Date(now.getTime() - EVENT_RETENTION_DAYS * 86_400_000);
  await AlertRepository.pruneEventsBefore(before.toISOString());
}

export const AlertService = {
  raise,
  saveChannel,
  getChannelView,
  updateSettings: AlertRepository.updateSettings,
  deleteChannel: AlertRepository.deleteChannel,
  listEvents: AlertRepository.listEvents,
  pruneOldEvents,
};

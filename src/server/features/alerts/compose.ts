import type { AlertDraft, AlertSeverity } from "./types";

export interface SlackPayload {
  text: string;
  blocks: unknown[];
}

const MAX_ALERTS_SHOWN = 10;
// Slack limits: header text 150 chars, section text 3000 chars.
const HEADER_MAX = 150;
const SECTION_MAX = 3000;
const TITLE_MAX = 300;

const SEVERITY_EMOJI: Record<AlertSeverity, string> = {
  info: ":information_source:",
  warning: ":warning:",
  critical: ":rotating_light:",
};

/** Slack mrkdwn treats these three as control characters. */
function escapeMrkdwn(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function truncate(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 3)}...` : value;
}

/** Escapes, then truncates without cutting an entity like "&amp;" in half. */
function escapeAndTruncate(value: string, max: number) {
  const escaped = escapeMrkdwn(value);
  if (escaped.length <= max) return escaped;
  return `${escaped.slice(0, max - 3).replace(/&[a-z]*$/, "")}...`;
}

function alertSection(alert: AlertDraft, appUrl: string | null) {
  const title = escapeAndTruncate(alert.title, TITLE_MAX);
  const heading =
    appUrl && alert.link
      ? `<${escapeMrkdwn(appUrl + alert.link)}|${title}>`
      : title;
  const text = `${SEVERITY_EMOJI[alert.severity]} *${heading}*`;
  const body = alert.body
    ? `\n${escapeAndTruncate(alert.body, SECTION_MAX - text.length - 1)}`
    : "";
  return { type: "section", text: { type: "mrkdwn", text: text + body } };
}

/**
 * One Slack message for one run: a header with the project name, the first
 * 10 alerts as sections, and "+N more in geo-autopilot" past that. Links are
 * absolute only when appUrl is set. text is the notification fallback.
 */
export function composeAlertMessage(input: {
  projectName: string;
  appUrl: string | null;
  alerts: AlertDraft[];
}): SlackPayload {
  const appUrl = input.appUrl ? input.appUrl.replace(/\/+$/, "") : null;
  const shown = input.alerts.slice(0, MAX_ALERTS_SHOWN);
  const more = input.alerts.length - shown.length;
  const count = `${input.alerts.length} alert${input.alerts.length === 1 ? "" : "s"}`;

  const blocks: unknown[] = [
    {
      type: "header",
      // plain_text is not parsed, so it needs no escaping.
      text: {
        type: "plain_text",
        text: truncate(`${input.projectName}: ${count}`, HEADER_MAX),
      },
    },
    ...shown.map((alert) => alertSection(alert, appUrl)),
  ];
  if (more > 0) {
    blocks.push({
      type: "context",
      elements: [{ type: "mrkdwn", text: `+${more} more in geo-autopilot` }],
    });
  }

  const titles = shown.map((alert) => alert.title).join("; ");
  const text = escapeAndTruncate(
    `${input.projectName}: ${count}. ${titles}${more > 0 ? ` (+${more} more)` : ""}`,
    SECTION_MAX,
  );
  return { text, blocks };
}

/**
 * Keeps a project under its daily alert cap. Sends the first alerts that
 * still fit, in the order given (sort by importance first); the rest are
 * dropped from Slack but still belong in the in-app feed.
 */
export function applyDailyCap<T>(
  alerts: T[],
  alreadySentToday: number,
  cap: number,
): { send: T[]; dropped: number } {
  const room = Math.max(0, cap - alreadySentToday);
  const send = alerts.slice(0, room);
  return { send, dropped: alerts.length - send.length };
}

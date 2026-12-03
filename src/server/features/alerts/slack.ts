import type { SlackPayload } from "./compose";

/**
 * Only Slack incoming webhooks: https, host exactly hooks.slack.com, no port,
 * no userinfo, path under /services/. Anything else could make the server
 * post to an address the user chose.
 */
export function isAllowedSlackWebhookUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname === "hooks.slack.com" &&
    parsed.port === "" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.pathname.startsWith("/services/")
  );
}

export type SlackSendResult =
  | { ok: true }
  | { ok: false; gone: boolean; retryable: boolean; reason: string };

// Slack's error bodies that mean the webhook will never work again.
const GONE_ERRORS = new Set([
  "invalid_token",
  "no_service",
  "channel_is_archived",
  "action_prohibited",
]);

const TIMEOUT_MS = 10_000;

/**
 * Posts one message to a Slack incoming webhook. gone means the webhook is
 * dead and the channel should be disabled; retryable means try again later.
 */
export async function sendSlackMessage(
  webhookUrl: string,
  payload: SlackPayload,
  fetchImpl: typeof fetch,
): Promise<SlackSendResult> {
  if (!isAllowedSlackWebhookUrl(webhookUrl)) {
    return {
      ok: false,
      gone: false,
      retryable: false,
      reason: "Not a Slack incoming webhook URL.",
    };
  }

  let response: Response;
  try {
    response = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return {
      ok: false,
      gone: false,
      retryable: true,
      reason: timedOut
        ? "Slack did not answer within 10 seconds."
        : "Could not reach Slack.",
    };
  }

  const status = response.status;
  if (status >= 200 && status < 300) return { ok: true };

  const body = (await response.text().catch(() => "")).trim().slice(0, 200);
  const reason = `Slack answered ${status}${body ? ` ${body}` : ""}.`;
  // A manual redirect is status 0 (opaque) in browsers and 3xx in Workers.
  if (status === 0 || (status >= 300 && status < 400)) {
    return {
      ok: false,
      gone: false,
      retryable: false,
      reason: `Slack redirected the request (${status}).`,
    };
  }
  const gone =
    status === 404 ||
    status === 410 ||
    (status === 403 && GONE_ERRORS.has(body));
  const retryable = !gone && (status === 429 || status >= 500);
  return { ok: false, gone, retryable, reason };
}

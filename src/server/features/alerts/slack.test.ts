import { describe, expect, it, vi } from "vitest";
import { isAllowedSlackWebhookUrl, sendSlackMessage } from "./slack";

const WEBHOOK = "https://hooks.slack.com/services/T000/B000/XXXX";
const payload = { text: "hi", blocks: [] };

describe("isAllowedSlackWebhookUrl", () => {
  it("accepts a Slack incoming webhook", () => {
    expect(isAllowedSlackWebhookUrl(WEBHOOK)).toBe(true);
  });

  it.each([
    "http://hooks.slack.com/services/T000/B000/XXXX",
    "https://example.com/services/T000/B000/XXXX",
    "https://hooks.slack.com.evil.example/services/T000/B000/XXXX",
    "https://evil.example@hooks.slack.com/services/T000/B000/XXXX",
    "https://hooks.slack.com@evil.example/services/T000/B000/XXXX",
    "https://hooks.slack.com:8443/services/T000/B000/XXXX",
    "https://hooks.slack.com/workflows/T000/B000/XXXX",
    "not a url",
  ])("rejects %s", (url) => {
    expect(isAllowedSlackWebhookUrl(url)).toBe(false);
  });
});

function answer(status: number, body: string) {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(body, { status }));
}

describe("sendSlackMessage", () => {
  it("never fetches a disallowed URL", async () => {
    const fetchImpl = answer(200, "ok");
    const result = await sendSlackMessage(
      "https://hooks.slack.com.evil.example/services/x",
      payload,
      fetchImpl,
    );
    expect(result).toMatchObject({ ok: false, gone: false, retryable: false });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("is ok when Slack answers 200 ok", async () => {
    const fetchImpl = answer(200, "ok");
    expect(await sendSlackMessage(WEBHOOK, payload, fetchImpl)).toEqual({
      ok: true,
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      WEBHOOK,
      expect.objectContaining({ method: "POST", redirect: "manual" }),
    );
  });

  it("marks a 404 no_service webhook as gone", async () => {
    const result = await sendSlackMessage(
      WEBHOOK,
      payload,
      answer(404, "no_service"),
    );
    expect(result).toMatchObject({ ok: false, gone: true, retryable: false });
  });

  it("marks a 403 invalid_token webhook as gone", async () => {
    const result = await sendSlackMessage(
      WEBHOOK,
      payload,
      answer(403, "invalid_token"),
    );
    expect(result).toMatchObject({ ok: false, gone: true });
  });

  it("retries a 429", async () => {
    const result = await sendSlackMessage(
      WEBHOOK,
      payload,
      answer(429, "rate_limited"),
    );
    expect(result).toMatchObject({ ok: false, gone: false, retryable: true });
  });

  it("neither retries nor disables on 400 invalid_payload", async () => {
    const result = await sendSlackMessage(
      WEBHOOK,
      payload,
      answer(400, "invalid_payload"),
    );
    expect(result).toMatchObject({ ok: false, gone: false, retryable: false });
  });

  it("treats a redirect as not ok", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "https://evil.example/" },
      }),
    );
    const result = await sendSlackMessage(WEBHOOK, payload, fetchImpl);
    expect(result).toMatchObject({ ok: false, gone: false, retryable: false });
  });
});

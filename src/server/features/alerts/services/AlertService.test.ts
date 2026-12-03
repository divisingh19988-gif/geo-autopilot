import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertDraft } from "../types";
import { AlertService } from "./AlertService";

const mocks = vi.hoisted(() => ({
  insertEvent: vi.fn(),
  getChannel: vi.fn(),
  countSentSince: vi.fn(),
  markEvents: vi.fn<(ids: string[], result: object) => Promise<void>>(),
  disableChannel: vi.fn(),
  sendSlackMessage: vi.fn(),
}));

vi.mock("../repositories/AlertRepository", () => ({
  AlertRepository: {
    insertEvent: mocks.insertEvent,
    getChannel: mocks.getChannel,
    countSentSince: mocks.countSentSince,
    markEvents: mocks.markEvents,
    disableChannel: mocks.disableChannel,
  },
}));
vi.mock(import("../slack"), async (importOriginal) => ({
  ...(await importOriginal()),
  sendSlackMessage: mocks.sendSlackMessage,
}));
vi.mock("@/server/features/autopilot/secrets", () => ({
  openSecret: async () => "https://hooks.slack.com/services/T/B/x",
  sealSecret: async (value: string) => value,
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {
    getProjectForOrganization: async () => ({ name: "Acme" }),
  },
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async () => undefined,
}));

const scope = { projectId: "p1", organizationId: "o1" };
const draftReady: AlertDraft = {
  type: "draft_ready",
  severity: "info",
  title: "Draft ready",
  body: "",
  link: null,
  dedupeKey: "draft_ready:i1",
};

function channel(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    disabledReason: null,
    slackWebhookUrl: "sealed",
    dailyCap: 20,
    notifyContent: true,
    notifyRank: true,
    ...overrides,
  };
}

beforeEach(() => {
  mocks.insertEvent.mockImplementation(async (row: AlertDraft) => ({
    id: row.dedupeKey,
  }));
  mocks.getChannel.mockResolvedValue(channel());
  mocks.countSentSince.mockResolvedValue(0);
  mocks.sendSlackMessage.mockResolvedValue({ ok: true });
});

describe("raising alerts", () => {
  it("sends a new alert to Slack and marks it sent", async () => {
    const result = await AlertService.raise({ ...scope, alerts: [draftReady] });

    expect(result).toEqual({ recorded: 1, sent: 1 });
    const [ids, marked] = mocks.markEvents.mock.calls[0] ?? [];
    expect(ids).toEqual(["draft_ready:i1"]);
    expect(marked).toHaveProperty("sentAt");
  });

  it("never sends the same change twice", async () => {
    mocks.insertEvent.mockResolvedValue(null);

    const result = await AlertService.raise({ ...scope, alerts: [draftReady] });

    expect(result).toEqual({ recorded: 0, sent: 0 });
    expect(mocks.sendSlackMessage).not.toHaveBeenCalled();
  });

  it("keeps a muted alert in the feed but doesn't send it", async () => {
    mocks.getChannel.mockResolvedValue(channel({ notifyContent: false }));

    const result = await AlertService.raise({ ...scope, alerts: [draftReady] });

    expect(result).toEqual({ recorded: 1, sent: 0 });
    expect(mocks.sendSlackMessage).not.toHaveBeenCalled();
  });

  it("switches the channel off when Slack says the webhook is gone", async () => {
    mocks.sendSlackMessage.mockResolvedValue({
      ok: false,
      gone: true,
      retryable: false,
      reason: "no_service",
    });

    await AlertService.raise({ ...scope, alerts: [draftReady] });

    expect(mocks.disableChannel).toHaveBeenCalledWith(
      "p1",
      expect.stringContaining("no_service"),
    );
  });
});

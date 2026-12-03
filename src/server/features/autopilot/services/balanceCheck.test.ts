import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkDataforseoBalance } from "./balanceCheck";

const mocks = vi.hoisted(() => ({
  env: {} as Record<string, string>,
  get: vi.fn(),
  listEnabledChannels: vi.fn(),
  getChannel: vi.fn(),
  raise: vi.fn(),
}));

vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: async (name: string) => mocks.env[name],
}));
vi.mock("@/server/lib/dataforseo/core", () => ({ dataforseoGet: mocks.get }));
vi.mock("@/server/features/alerts/repositories/AlertRepository", () => ({
  AlertRepository: {
    listEnabledChannels: mocks.listEnabledChannels,
    getChannel: mocks.getChannel,
  },
}));
vi.mock("@/server/features/alerts/services/AlertService", () => ({
  AlertService: { raise: mocks.raise },
}));
vi.mock("../repositories/AutopilotStateRepository", () => ({
  AutopilotStateRepository: { update: vi.fn() },
}));

function balance(value: number) {
  return { tasks: [{ result: [{ money: { balance: value } }] }] };
}

beforeEach(() => {
  mocks.env = { DATAFORSEO_API_KEY: "key" };
  mocks.listEnabledChannels.mockResolvedValue([
    { projectId: "p1", organizationId: "o1" },
  ]);
  mocks.getChannel.mockResolvedValue({ balanceThresholdUsd: 5 });
});

describe("DataForSEO balance check", () => {
  it("warns when the balance is under the project's threshold", async () => {
    mocks.get.mockResolvedValue(balance(3.5));

    await checkDataforseoBalance(new Date());

    expect(mocks.raise).toHaveBeenCalledOnce();
  });

  it("stays quiet above the threshold", async () => {
    mocks.get.mockResolvedValue(balance(40));

    await checkDataforseoBalance(new Date());

    expect(mocks.raise).not.toHaveBeenCalled();
  });

  it("skips installs without their own DataForSEO account", async () => {
    mocks.env = { TREG_API_TOKEN: "t" };

    await checkDataforseoBalance(new Date());

    expect(mocks.get).not.toHaveBeenCalled();
  });
});

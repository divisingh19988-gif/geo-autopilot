import { beforeEach, describe, expect, it, vi } from "vitest";
import { runBacklinkMonitors } from "./backlinkMonitor";

const mocks = vi.hoisted(() => ({
  listDue: vi.fn(),
  claim: vi.fn(),
  setSkip: vi.fn(),
  liveDomains: vi.fn(),
  countSeen: vi.fn(),
  recordDomains: vi.fn(),
  insertSnapshot: vi.fn(),
  summary: vi.fn(),
  referring: vi.fn(),
  raise: vi.fn<(input: { alerts: { type: string }[] }) => Promise<unknown>>(),
}));

vi.mock("../repositories/ScheduleRepository", () => ({
  ScheduleRepository: {
    listDueBacklinkMonitors: mocks.listDue,
    claimBacklinkMonitor: mocks.claim,
    setBacklinkSkipReason: mocks.setSkip,
    liveDomains: mocks.liveDomains,
    countDomainsEverSeen: mocks.countSeen,
    recordDomains: mocks.recordDomains,
    insertBacklinkSnapshot: mocks.insertSnapshot,
  },
}));
vi.mock("./paused", () => ({ isProjectPaused: async () => false }));
vi.mock("@/server/lib/dataforseo/backlinks", () => ({
  fetchBacklinksSummary: mocks.summary,
  fetchReferringDomains: mocks.referring,
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {
    getProjectForOrganization: async () => ({
      domain: "https://acme.example/",
    }),
  },
}));
vi.mock("@/server/features/alerts/services/AlertService", () => ({
  AlertService: { raise: mocks.raise },
}));

function domains(names: string[], totalCount: number | null = names.length) {
  return {
    data: { items: names.map((domain) => ({ domain })), totalCount },
    billing: {},
  };
}

beforeEach(() => {
  mocks.listDue.mockResolvedValue([
    {
      id: "m1",
      projectId: "p1",
      organizationId: "o1",
      nextRunAt: "2026-12-01T00:00:00Z",
    },
  ]);
  mocks.claim.mockResolvedValue(true);
  mocks.summary.mockResolvedValue({
    data: { referring_domains: 2 },
    billing: {},
  });
  mocks.countSeen.mockResolvedValue(1);
  mocks.liveDomains.mockResolvedValue(["old.example", "kept.example"]);
  mocks.referring.mockResolvedValue(domains(["kept.example", "new.example"]));
});

describe("backlink monitoring", () => {
  it("records the first run as a baseline without alerts", async () => {
    mocks.countSeen.mockResolvedValue(0);
    mocks.liveDomains.mockResolvedValue([]);

    await runBacklinkMonitors(new Date());

    expect(mocks.recordDomains).toHaveBeenCalledOnce();
    expect(mocks.raise).not.toHaveBeenCalled();
  });

  it("alerts on domains gained and lost against the last run", async () => {
    await runBacklinkMonitors(new Date());

    expect(mocks.recordDomains).toHaveBeenCalledWith({
      projectId: "p1",
      seen: ["kept.example", "new.example"],
      lost: ["old.example"],
    });
    const types = mocks.raise.mock.calls[0]?.[0].alerts.map(
      (alert) => alert.type,
    );
    expect(types).toEqual(["backlinks_lost", "backlinks_new"]);
  });

  it("doesn't call a domain lost when only part of the list came back", async () => {
    mocks.referring.mockResolvedValue(domains(["kept.example"], 5000));

    await runBacklinkMonitors(new Date());

    expect(mocks.recordDomains).toHaveBeenCalledWith(
      expect.objectContaining({ lost: [] }),
    );
  });

  it("explains a refused Backlinks API call instead of failing silently", async () => {
    mocks.summary.mockRejectedValue(new Error("40204: Access denied"));

    await runBacklinkMonitors(new Date());

    expect(mocks.setSkip).toHaveBeenCalledWith(
      "m1",
      expect.stringContaining("activated"),
    );
    expect(mocks.raise.mock.calls[0]?.[0].alerts[0]?.type).toBe(
      "autopilot_failure",
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RankChangeInput } from "../detectors";
import { watchForChanges } from "./changeWatch";

const mocks = vi.hoisted(() => ({
  listWatchedProjects: vi.fn(),
  recentRankInputs: vi.fn(),
  recentAiRuns: vi.fn(),
  raise: vi.fn<(input: { projectId: string }) => Promise<unknown>>(),
}));

vi.mock("../repositories/ChangeSourceRepository", () => ({
  ChangeSourceRepository: {
    listWatchedProjects: mocks.listWatchedProjects,
    recentRankInputs: mocks.recentRankInputs,
    recentAiRuns: mocks.recentAiRuns,
  },
}));
vi.mock("./AlertService", () => ({ AlertService: { raise: mocks.raise } }));

function watched(projectId: string) {
  return {
    projectId,
    organizationId: "o1",
    rankDropThreshold: 5,
    rankMinVolume: 0,
  };
}

function run(id: string, position: number) {
  return {
    id,
    snapshots: [
      { trackingKeywordId: "k1", device: "desktop" as const, position },
    ],
  };
}

/** A keyword at 3 that fell to 30: a large single drop. */
function bigDrop(projectId: string): RankChangeInput {
  return {
    projectId,
    keywords: [{ id: "k1", keyword: "crm for freelancers", searchVolume: 500 }],
    runs: [run("r1", 3), run("r2", 3), run("r3", 30)],
  };
}

beforeEach(() => {
  mocks.listWatchedProjects.mockResolvedValue([watched("p1")]);
  mocks.recentRankInputs.mockResolvedValue([]);
  mocks.recentAiRuns.mockResolvedValue(null);
});

describe("watching for changes", () => {
  it("raises a rank drop for the project it happened in", async () => {
    mocks.recentRankInputs.mockResolvedValue([bigDrop("p1")]);

    await watchForChanges();

    expect(mocks.raise).toHaveBeenCalledOnce();
    const [input] = mocks.raise.mock.calls[0] ?? [];
    expect(input).toMatchObject({ projectId: "p1", organizationId: "o1" });
  });

  it("raises nothing when nothing changed", async () => {
    await watchForChanges();

    expect(mocks.raise).not.toHaveBeenCalled();
  });

  it("keeps watching other projects when one fails", async () => {
    mocks.listWatchedProjects.mockResolvedValue([watched("p1"), watched("p2")]);
    mocks.recentRankInputs.mockImplementation(async (projectId: string) => {
      if (projectId === "p1") throw new Error("database busy");
      return [bigDrop("p2")];
    });

    await watchForChanges();

    expect(mocks.raise).toHaveBeenCalledOnce();
  });
});

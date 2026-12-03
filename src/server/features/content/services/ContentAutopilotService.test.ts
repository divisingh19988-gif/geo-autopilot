import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContentAutopilotService } from "./ContentAutopilotService";

const mocks = vi.hoisted(() => ({
  getItem: vi.fn(),
  transition: vi.fn(),
  getSettings: vi.fn(),
  upsertSettings: vi.fn(),
  listItems: vi.fn(),
  adapterFor: vi.fn(),
  schedule: vi.fn(),
  getProject: vi.fn(),
  getProjectContext: vi.fn(),
  getCmsView: vi.fn(),
  getChannelView: vi.fn(),
  costTracking: vi.fn(),
  getOpenRouterAccess: vi.fn(),
}));

vi.mock("../repositories/ContentRepository", () => ({
  ContentRepository: {
    getItem: mocks.getItem,
    transition: mocks.transition,
    getSettings: mocks.getSettings,
    upsertSettings: mocks.upsertSettings,
    listItems: mocks.listItems,
  },
}));
vi.mock("@/server/features/cms/services/CmsService", () => ({
  CmsService: { adapterFor: mocks.adapterFor, getView: mocks.getCmsView },
}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: { getProjectForOrganization: mocks.getProject },
}));
vi.mock(
  "@/server/features/project-context/services/ProjectContextService",
  () => ({ getProjectContext: mocks.getProjectContext }),
);
vi.mock("@/server/features/alerts/services/AlertService", () => ({
  AlertService: { getChannelView: mocks.getChannelView, raise: vi.fn() },
}));
vi.mock("./writer", () => ({ costTracking: mocks.costTracking }));
vi.mock("./cmsSync", () => ({ syncCmsItems: vi.fn() }));
vi.mock(
  "@/server/features/autopilot/repositories/AutopilotStateRepository",
  () => ({ AutopilotStateRepository: { get: vi.fn() } }),
);
vi.mock("@/server/lib/openrouter", () => ({
  getOpenRouterAccess: mocks.getOpenRouterAccess,
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getWorkersEnv: async () => ({}),
  getOptionalEnvValue: async () => undefined,
}));

const scope = { projectId: "p1", organizationId: "o1" };
const admin = { ...scope, userId: "u1", role: "admin" };
const member = { ...scope, userId: "u2", role: "member" };

function draftItem() {
  return {
    id: "i1",
    projectId: "p1",
    organizationId: "o1",
    status: "in_cms_draft",
    cmsPostId: "42",
  };
}

beforeEach(() => {
  mocks.getItem.mockResolvedValue(draftItem());
  mocks.transition.mockResolvedValue(true);
  mocks.getSettings.mockResolvedValue({
    timezone: "UTC",
    publishHour: 9,
    postsPerWeek: 2,
    enabled: false,
  });
  mocks.listItems.mockResolvedValue([]);
  mocks.adapterFor.mockResolvedValue({
    adapter: { schedule: mocks.schedule },
    row: { provider: "wordpress" },
  });
  mocks.schedule.mockResolvedValue(undefined);
  mocks.getProject.mockResolvedValue({ domain: "example.com" });
  mocks.getProjectContext.mockResolvedValue({ sections: [] });
  mocks.getCmsView.mockResolvedValue(null);
  mocks.getChannelView.mockResolvedValue(null);
  mocks.costTracking.mockResolvedValue({ mode: "reported" });
  mocks.getOpenRouterAccess.mockReturnValue({ apiKey: "key" });
  mocks.upsertSettings.mockResolvedValue({});
});

describe("approving drafts", () => {
  it("refuses a member", async () => {
    await expect(
      ContentAutopilotService.approve(member, "i1"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(mocks.schedule).not.toHaveBeenCalled();
  });

  it("schedules the CMS post in the next slot and nothing else", async () => {
    const result = await ContentAutopilotService.approve(admin, "i1");

    expect(mocks.schedule).toHaveBeenCalledWith(
      "42",
      new Date(result.scheduledFor),
    );
    expect(mocks.transition).toHaveBeenLastCalledWith("i1", ["approved"], {
      status: "scheduled",
    });
  });

  it("puts the draft back when the CMS refuses the schedule", async () => {
    mocks.schedule.mockRejectedValue(new Error("rest_cannot_edit"));

    await expect(ContentAutopilotService.approve(admin, "i1")).rejects.toThrow(
      /didn't accept the schedule/,
    );
    expect(mocks.transition).toHaveBeenLastCalledWith("i1", ["approved"], {
      status: "in_cms_draft",
      scheduledFor: null,
      decidedByUserId: null,
    });
  });
});

describe("turning the autopilot on", () => {
  it("refuses and stays off until the project is ready", async () => {
    await expect(
      ContentAutopilotService.saveSettings(scope, { enabled: true }),
    ).rejects.toThrow(/Writing preferences/);
    expect(mocks.upsertSettings).toHaveBeenLastCalledWith({
      ...scope,
      settings: { enabled: false, nextRunAt: null },
    });
  });

  it("rejects more than 7 posts a week", async () => {
    await expect(
      ContentAutopilotService.saveSettings(scope, { postsPerWeek: 8 }),
    ).rejects.toThrow(/1 to 7/);
  });
});

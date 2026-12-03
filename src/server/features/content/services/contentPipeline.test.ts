import { beforeEach, describe, expect, it, vi } from "vitest";
import { pushItem } from "./contentPipeline";

const mocks = vi.hoisted(() => ({
  getItemById: vi.fn(),
  updateItem: vi.fn(),
  transition: vi.fn(),
  createDraft: vi.fn(),
  updateDraft: vi.fn(),
  raise: vi.fn<(input: { alerts: { type: string }[] }) => Promise<unknown>>(),
}));

vi.mock("../repositories/ContentRepository", () => ({
  ContentRepository: {
    getItemById: mocks.getItemById,
    updateItem: mocks.updateItem,
    transition: mocks.transition,
  },
}));
vi.mock("@/server/features/cms/services/CmsService", () => ({
  CmsService: {
    adapterFor: async () => ({
      adapter: {
        createDraft: mocks.createDraft,
        updateDraft: mocks.updateDraft,
      },
      row: { supportsSchema: true },
    }),
  },
}));
vi.mock("@/server/features/alerts/services/AlertService", () => ({
  AlertService: { raise: mocks.raise },
}));
// The rest of the pipeline is not under test here.
vi.mock("./targets", () => ({ listCandidates: vi.fn() }));
vi.mock("./writer", () => ({}));
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {},
}));
vi.mock(
  "@/server/features/project-context/services/ProjectContextService",
  () => ({}),
);
vi.mock("@/server/lib/dataforseo/serp", () => ({}));
vi.mock("@/server/lib/scrape", () => ({}));

function drafted(overrides: Record<string, unknown> = {}) {
  return {
    id: "i1",
    projectId: "p1",
    organizationId: "o1",
    keyword: "best crm for freelancers",
    reason: "Saved keyword",
    title: "The best CRM for freelancers",
    draftHtml: "<p>Body</p>",
    metaDescription: "Meta",
    jsonLd: "{}",
    cmsPostId: null,
    ...overrides,
  };
}

beforeEach(() => {
  mocks.getItemById.mockResolvedValue(drafted());
  mocks.createDraft.mockResolvedValue({
    postId: "42",
    url: null,
    editUrl: "e",
  });
  mocks.updateDraft.mockResolvedValue({
    postId: "42",
    url: null,
    editUrl: "e",
  });
  mocks.transition.mockResolvedValue(true);
});

describe("pushing a draft to the CMS", () => {
  it("creates the post, saves its id, and says the draft is ready", async () => {
    await pushItem("i1");

    expect(mocks.createDraft).toHaveBeenCalledOnce();
    expect(mocks.updateItem).toHaveBeenCalledWith("i1", {
      cmsPostId: "42",
      cmsUrl: null,
      cmsEditUrl: "e",
    });
    expect(mocks.raise.mock.calls[0]?.[0].alerts[0].type).toBe("draft_ready");
  });

  it("updates the saved post on a replay instead of creating a second one", async () => {
    mocks.getItemById.mockResolvedValue(drafted({ cmsPostId: "42" }));

    await pushItem("i1");

    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.updateDraft).toHaveBeenCalledWith("42", expect.any(Object));
  });
});

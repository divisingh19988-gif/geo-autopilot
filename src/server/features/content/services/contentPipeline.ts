import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import {
  getProjectContext,
  renderProjectContextMarkdown,
} from "@/server/features/project-context/services/ProjectContextService";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import { CmsService } from "@/server/features/cms/services/CmsService";
import { fetchLiveSerp } from "@/server/lib/dataforseo/serp";
import { discoverSiteUrls, readPages } from "@/server/lib/scrape";
import { describeError } from "@/server/lib/errors";
import {
  normalizeKeyword,
  runQualityGate,
} from "@/server/features/content/gate/qualityGate";
import { slugify } from "@/server/features/cms/adapters/html";
import { ContentRepository } from "../repositories/ContentRepository";
import { listCandidates } from "./targets";
import { monthStart } from "./schedule";
import {
  costTracking,
  requireDraftingConfigured,
  writeBrief,
  writeDraft,
  type ContentBrief,
  type ResearchPage,
  type WriterContext,
} from "./writer";

// The steps of one content run, called by ContentWorkflow. Each step reads
// what it needs from the database and saves its result before returning, so
// a step the engine replays never repeats a paid call it already made.

const CANDIDATES_PER_RUN = 5;
const SERP_OVERLAP_LIMIT = 3;
const PAGES_TO_READ = 5;
const MIN_INTERNAL_LINKS = 2;
const MIN_WORDS = 800;

interface Scope {
  projectId: string;
  organizationId: string;
}

function bareDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

function sameSite(url: string, domain: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host === domain || host.endsWith(`.${domain}`);
  } catch {
    return false;
  }
}

async function loadProject(scope: Scope) {
  const project = await ProjectRepository.getProjectForOrganization(
    scope.projectId,
    scope.organizationId,
  );
  if (!project?.domain) {
    throw new Error(
      "The project needs a website before the autopilot can write for it.",
    );
  }
  return { ...project, domain: bareDomain(project.domain) };
}

/**
 * Finds the next topic worth writing and saves it as a content item, with
 * the Google results it was checked against. A candidate is skipped when the
 * site already ranks in the top 10, a page on the site already covers it, or
 * its results share 3 or more URLs with a topic already written (the same
 * search intent).
 */
export async function pickTarget(
  scope: Scope,
): Promise<{ itemId: string } | { skipped: string }> {
  const settings = await ContentRepository.getSettings(scope.projectId);
  if (!settings) return { skipped: "Autopilot isn't set up." };
  const project = await loadProject(scope);
  const existing = await ContentRepository.listNormalizedKeywords(
    scope.projectId,
  );
  const candidates = await listCandidates({
    projectId: scope.projectId,
    useSavedKeywords: settings.useSavedKeywords,
    useSearchConsole: settings.useSearchConsole,
    useAiPrompts: settings.useAiPrompts,
    existingKeywords: existing,
  });
  if (!candidates.length) {
    return {
      skipped:
        "No new topics to write about. Save keywords, connect Search Console or track AI prompts.",
    };
  }

  const sitePaths = (await discoverSiteUrls(project.domain, 300)).urls.map(
    (url) => url.toLowerCase(),
  );
  const serpByItem = await ContentRepository.listSerpUrlsByItem(
    scope.projectId,
  );
  const skips: string[] = [];

  for (const candidate of candidates.slice(0, CANDIDATES_PER_RUN)) {
    const slug = slugify(candidate.keyword);
    if (slug !== "post" && sitePaths.some((url) => url.includes(slug))) {
      skips.push(
        `"${candidate.keyword}": a page on the site already covers it`,
      );
      continue;
    }
    const serp = await fetchLiveSerp({
      keyword: candidate.keyword,
      locationCode: project.locationCode,
      languageCode: project.languageCode,
      depth: 10,
    });
    const organic = serp.data
      .filter((item) => item.type === "organic" && item.url)
      .slice(0, 10);
    if (
      organic.some((item) => item.url && sameSite(item.url, project.domain))
    ) {
      skips.push(`"${candidate.keyword}": you already rank in the top 10`);
      continue;
    }
    const urls = organic.map((item) => item.url!);
    const clash = [...serpByItem.values()].some(
      (previous) =>
        previous.filter((url) => urls.includes(url)).length >=
        SERP_OVERLAP_LIMIT,
    );
    if (clash) {
      skips.push(
        `"${candidate.keyword}": same search results as a topic already written`,
      );
      continue;
    }

    const item = await ContentRepository.insertItem({
      projectId: scope.projectId,
      organizationId: scope.organizationId,
      keyword: candidate.keyword,
      normalizedKeyword: normalizeKeyword(candidate.keyword),
      source: candidate.source,
      reason: candidate.reason,
    });
    if (!item) continue;
    await ContentRepository.replaceSources(item.id, [
      ...organic.map((row) => ({
        url: row.url!,
        title: row.title ?? null,
        kind: "serp" as const,
      })),
      ...candidate.aiCitedUrls.map((url) => ({
        url,
        title: null,
        kind: "ai_cited" as const,
      })),
    ]);
    await ContentRepository.updateItem(item.id, { status: "researching" });
    return { itemId: item.id };
  }
  return {
    skipped: `Every candidate was already covered. ${skips.join("; ")}.`,
  };
}

/** Reads the top pages. Returned (not stored): it is the drafting input. */
export async function researchItem(itemId: string): Promise<ResearchPage[]> {
  const sources = await ContentRepository.listSources(itemId);
  const serpUrls = sources
    .filter((source) => source.kind === "serp")
    .map((source) => source.url);
  const result = await readPages(serpUrls, PAGES_TO_READ);
  return result.pages.map((page) => ({
    url: page.url,
    title: page.title,
    text: page.text,
  }));
}

async function writerContext(
  itemId: string,
  pages: ResearchPage[],
): Promise<{ context: WriterContext; scope: Scope }> {
  const item = await ContentRepository.getItemById(itemId);
  if (!item) throw new Error("The content item no longer exists.");
  const scope = {
    projectId: item.projectId,
    organizationId: item.organizationId,
  };
  const [project, settings, projectContext, sources] = await Promise.all([
    loadProject(scope),
    ContentRepository.getSettings(item.projectId),
    getProjectContext(item.projectId),
    ContentRepository.listSources(itemId),
  ]);
  return {
    scope,
    context: {
      keyword: item.keyword,
      languageCode: project.languageCode,
      brandName: projectContext.brandName ?? project.brandName ?? project.name,
      domain: project.domain,
      projectContextMarkdown: renderProjectContextMarkdown(projectContext),
      internalLinks: projectContext.keyPages.map((page) => ({
        url: page.url,
        topic: page.topic,
      })),
      authorName: settings?.authorName ?? project.name,
      authorBio: settings?.authorBio ?? "",
      serp: sources
        .filter((source) => source.kind === "serp")
        .map((source) => ({
          url: source.url,
          title: source.title,
          description: null,
        })),
      pages,
      aiCitedUrls: sources
        .filter((source) => source.kind === "ai_cited")
        .map((source) => source.url),
    },
  };
}

/** Stops the run when this month's spend has reached the budget. */
async function assertWithinBudget(scope: Scope) {
  const settings = await ContentRepository.getSettings(scope.projectId);
  if (!settings) throw new Error("Autopilot isn't set up.");
  requireDraftingConfigured(await costTracking(), settings.monthlyBudgetUsd);
  const now = new Date();
  const spent = await ContentRepository.costSince(
    scope.projectId,
    monthStart(now).toISOString(),
  );
  if (settings.monthlyBudgetUsd > 0 && spent >= settings.monthlyBudgetUsd) {
    await AlertService.raise({
      ...scope,
      alerts: [
        {
          type: "budget_reached",
          severity: "warning",
          title: `Content budget reached: ${spent.toFixed(2)} of ${settings.monthlyBudgetUsd.toFixed(2)} USD this month`,
          body: "The autopilot pauses writing until next month or until you raise the budget.",
          link: `/p/${scope.projectId}/autopilot`,
          dedupeKey: `budget:${now.toISOString().slice(0, 7)}`,
        },
      ],
    });
    throw new Error("This month's content budget is used up.");
  }
}

export async function briefItem(
  itemId: string,
  pages: ResearchPage[],
): Promise<ContentBrief> {
  const { context, scope } = await writerContext(itemId, pages);
  await assertWithinBudget(scope);
  const { brief, costUsd } = await writeBrief(context);
  await ContentRepository.addCost(itemId, costUsd);
  await ContentRepository.updateItem(itemId, {
    briefMd: [
      `Search intent: ${brief.searchIntent}`,
      `Angle: ${brief.angle}`,
      "",
      ...brief.outline.map((heading) => `- ${heading}`),
    ].join("\n"),
  });
  return brief;
}

/**
 * Writes the draft and runs the quality gate on it. Returns what failed so
 * the workflow can try once more with that feedback.
 */
export async function draftItem(
  itemId: string,
  pages: ResearchPage[],
  brief: ContentBrief,
  feedback: string[],
): Promise<{ passed: boolean; feedback: string[] }> {
  const { context, scope } = await writerContext(itemId, pages);
  await assertWithinBudget(scope);
  const loaded = await CmsService.adapterFor(scope.projectId);
  if (!loaded) throw new Error("Connect a CMS before the autopilot writes.");
  const { draft, costUsd } = await writeDraft(context, brief, feedback);
  await ContentRepository.addCost(itemId, costUsd);

  const sourceUrls = brief.facts.map((fact) => fact.sourceUrl);
  const gate = runQualityGate({
    title: draft.title,
    html: draft.html,
    keyword: context.keyword,
    metaDescription: draft.metaDescription,
    jsonLd: loaded.row.supportsSchema ? draft.jsonLd : null,
    sourceUrls: [...new Set([...sourceUrls, ...pages.map((page) => page.url)])],
    projectDomain: context.domain,
    competitorPages: pages.map((page) => ({ url: page.url, text: page.text })),
    requireSchema: loaded.row.supportsSchema,
    minInternalLinks: MIN_INTERNAL_LINKS,
    minWords: MIN_WORDS,
  });
  const item = await ContentRepository.getItemById(itemId);
  await ContentRepository.updateItem(itemId, {
    title: draft.title,
    metaDescription: draft.metaDescription,
    draftHtml: gate.html,
    jsonLd: loaded.row.supportsSchema ? draft.jsonLd : null,
    gateReport: JSON.stringify(gate.checks),
    needsImage: true,
    attempts: (item?.attempts ?? 0) + 1,
    status: "drafted",
  });
  return {
    passed: gate.passed,
    feedback: gate.checks
      .filter((check) => check.status === "fail")
      .map((check) => `${check.label}: ${check.detail}`),
  };
}

/**
 * Puts the draft in the CMS as a draft. The post id is saved right after the
 * CMS answers, so a replay updates that post instead of creating another.
 */
export async function pushItem(itemId: string): Promise<void> {
  const item = await ContentRepository.getItemById(itemId);
  if (!item?.draftHtml || !item.title)
    throw new Error("There is no draft to send.");
  const loaded = await CmsService.adapterFor(item.projectId);
  if (!loaded) throw new Error("No CMS is connected.");
  const draft = {
    title: item.title,
    html: item.draftHtml,
    metaDescription: item.metaDescription,
    jsonLd: item.jsonLd,
    slug: slugify(item.keyword),
  };
  const ref = item.cmsPostId
    ? await loaded.adapter.updateDraft(item.cmsPostId, draft)
    : await loaded.adapter.createDraft(draft);
  await ContentRepository.updateItem(itemId, {
    cmsPostId: ref.postId,
    cmsUrl: ref.url,
    cmsEditUrl: ref.editUrl,
  });
  await ContentRepository.transition(itemId, ["drafted"], {
    status: "in_cms_draft",
  });
  await AlertService.raise({
    projectId: item.projectId,
    organizationId: item.organizationId,
    alerts: [
      {
        type: "draft_ready",
        severity: "info",
        title: `Draft ready for review: ${item.title}`,
        body: `Keyword "${item.keyword}". ${item.reason}. It is a draft in your CMS and goes live only after you approve it.`,
        link: `/p/${item.projectId}/autopilot`,
        dedupeKey: `draft_ready:${itemId}`,
      },
    ],
  });
}

/** Records why a run stopped and tells the project's channel. */
export async function failItem(
  scope: Scope,
  itemId: string | null,
  error: unknown,
): Promise<void> {
  const reason = error instanceof Error ? error.message : describeError(error);
  if (itemId) {
    await ContentRepository.transition(
      itemId,
      ["queued", "researching", "drafted"],
      { status: "failed", failureReason: reason },
    );
  } else {
    await ContentRepository.setSkipReason(scope.projectId, reason);
  }
  await AlertService.raise({
    ...scope,
    alerts: [
      {
        type: "autopilot_failure",
        severity: "warning",
        title: "The content autopilot stopped",
        body: reason,
        link: `/p/${scope.projectId}/autopilot`,
        dedupeKey: `failure:${itemId ?? scope.projectId}:${new Date().toISOString().slice(0, 13)}`,
      },
    ],
  });
}

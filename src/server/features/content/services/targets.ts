import { and, desc, eq, inArray } from "drizzle-orm";
import { sortBy } from "remeda";
import { db } from "@/db";
import {
  aiMatches,
  aiObservations,
  aiPrompts,
  aiRuns,
  aiSources,
  aiTrackers,
  keywordMetrics,
  savedKeywords,
} from "@/db/schema";
import { GscService } from "@/server/features/gsc/services/GscService";
import { normalizeKeyword } from "@/server/features/content/gate/qualityGate";
import type { ContentItemRow } from "../repositories/ContentRepository";

export interface ContentCandidate {
  keyword: string;
  source: ContentItemRow["source"];
  reason: string;
  /** Pages AI engines cited for this topic, researched alongside Google. */
  aiCitedUrls: string[];
}

const MAX_PER_SOURCE = 15;

async function fromSavedKeywords(
  projectId: string,
): Promise<ContentCandidate[]> {
  const rows = await db
    .select({
      keyword: savedKeywords.keyword,
      volume: keywordMetrics.searchVolume,
    })
    .from(savedKeywords)
    .leftJoin(
      keywordMetrics,
      and(
        eq(keywordMetrics.projectId, savedKeywords.projectId),
        eq(keywordMetrics.keyword, savedKeywords.keyword),
        eq(keywordMetrics.locationCode, savedKeywords.locationCode),
      ),
    )
    .where(eq(savedKeywords.projectId, projectId));
  return sortBy(rows, [(row) => row.volume ?? -1, "desc"])
    .slice(0, MAX_PER_SOURCE)
    .map((row) => ({
      keyword: row.keyword,
      source: "saved_keyword" as const,
      reason:
        row.volume === null
          ? "Saved keyword"
          : `Saved keyword, ${row.volume.toLocaleString("en-US")} searches a month`,
      aiCitedUrls: [],
    }));
}

/**
 * Queries where the site already shows on page 2 (positions 11 to 30) with
 * real impressions: the cheapest wins. Skipped without a Search Console
 * connection, which a self-host needs a Google OAuth client for.
 */
async function fromSearchConsole(
  projectId: string,
): Promise<ContentCandidate[]> {
  if (!(await GscService.getConnection(projectId))) return [];
  try {
    const result = await GscService.getPerformance({
      projectId,
      dimensions: ["query"],
      dateRange: "last_28_days",
      rowLimit: 500,
    });
    const pageTwo = result.rows.filter(
      (row) =>
        row.position >= 11 && row.position <= 30 && row.impressions >= 50,
    );
    return sortBy(pageTwo, [(row) => row.impressions, "desc"])
      .slice(0, MAX_PER_SOURCE)
      .map((row) => ({
        keyword: row.keys?.[0] ?? "",
        source: "search_console" as const,
        reason: `Search Console: position ${Math.round(row.position)}, ${row.impressions.toLocaleString("en-US")} views in 28 days`,
        aiCitedUrls: [],
      }))
      .filter((candidate) => candidate.keyword);
  } catch (error) {
    console.warn("[content] Search Console candidates unavailable", error);
    return [];
  }
}

/** Tracked prompts where the latest AI visibility run never cited the brand. */
async function fromAiPrompts(projectId: string): Promise<ContentCandidate[]> {
  const [run] = await db
    .select({ id: aiRuns.id })
    .from(aiRuns)
    .innerJoin(aiTrackers, eq(aiTrackers.id, aiRuns.trackerId))
    .where(
      and(
        eq(aiTrackers.projectId, projectId),
        inArray(aiRuns.status, ["completed", "partial"]),
      ),
    )
    .orderBy(desc(aiRuns.createdAt))
    .limit(1);
  if (!run) return [];

  const observations = await db
    .select({
      id: aiObservations.id,
      promptId: aiObservations.promptId,
      topic: aiPrompts.topic,
      text: aiPrompts.text,
    })
    .from(aiObservations)
    .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
    .where(eq(aiObservations.runId, run.id));
  if (!observations.length) return [];

  const observationIds = observations.map((row) => row.id);
  const cited = await db
    .select({ observationId: aiMatches.observationId })
    .from(aiMatches)
    .where(
      and(
        inArray(aiMatches.observationId, observationIds),
        eq(aiMatches.own, true),
        eq(aiMatches.cited, true),
      ),
    );
  const citedObservations = new Set(cited.map((row) => row.observationId));
  const sources = await db
    .select({ observationId: aiSources.observationId, url: aiSources.url })
    .from(aiSources)
    .where(inArray(aiSources.observationId, observationIds));

  const byPrompt = new Map<
    string,
    { topic: string; text: string; cited: boolean; urls: Set<string> }
  >();
  for (const row of observations) {
    const entry = byPrompt.get(row.promptId) ?? {
      topic: row.topic,
      text: row.text,
      cited: false,
      urls: new Set<string>(),
    };
    if (citedObservations.has(row.id)) entry.cited = true;
    for (const source of sources) {
      if (source.observationId === row.id) entry.urls.add(source.url);
    }
    byPrompt.set(row.promptId, entry);
  }
  return [...byPrompt.values()]
    .filter((entry) => !entry.cited)
    .slice(0, MAX_PER_SOURCE)
    .map((entry) => ({
      keyword: entry.topic,
      source: "ai_prompt" as const,
      reason: `AI answers to "${entry.text}" don't cite you`,
      aiCitedUrls: [...entry.urls].slice(0, 10),
    }));
}

/**
 * Candidate topics in priority order (Search Console page 2 first, then AI
 * gaps, then saved keywords), minus topics this project already has an item
 * for. The workflow still checks each one against the live results before
 * writing.
 */
export async function listCandidates(input: {
  projectId: string;
  useSavedKeywords: boolean;
  useSearchConsole: boolean;
  useAiPrompts: boolean;
  existingKeywords: string[];
}): Promise<ContentCandidate[]> {
  const groups = await Promise.all([
    input.useSearchConsole ? fromSearchConsole(input.projectId) : [],
    input.useAiPrompts ? fromAiPrompts(input.projectId) : [],
    input.useSavedKeywords ? fromSavedKeywords(input.projectId) : [],
  ]);
  const seen = new Set(input.existingKeywords);
  const result: ContentCandidate[] = [];
  for (const candidate of groups.flat()) {
    const key = normalizeKeyword(candidate.keyword);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(candidate);
  }
  return result;
}

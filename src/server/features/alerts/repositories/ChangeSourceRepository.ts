import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { reverse } from "remeda";
import { db } from "@/db";
import {
  aiMatches,
  aiObservations,
  aiPrompts,
  aiRuns,
  alertChannels,
  rankCheckRuns,
  rankSnapshots,
  rankTrackingConfigs,
  rankTrackingKeywords,
} from "@/db/schema";
import type { AiAnswer, AiRunAnswers, RankChangeInput } from "../detectors";

// Reads the data the change detectors compare, from OpenSEO's own rank
// tracking and AI visibility tables. Read-only: nothing here writes.

/** Projects that asked for alerts, with their organization. */
async function listWatchedProjects() {
  return db
    .select({
      projectId: alertChannels.projectId,
      organizationId: alertChannels.organizationId,
      rankDropThreshold: alertChannels.rankDropThreshold,
      rankMinVolume: alertChannels.rankMinVolume,
    })
    .from(alertChannels)
    .where(eq(alertChannels.enabled, true));
}

/**
 * For each tracker config of the project whose latest completed run ended
 * after `since`: its last 4 completed runs (oldest first) with snapshots,
 * and its keywords. Nothing for configs with no recent run.
 */
async function recentRankInputs(
  projectId: string,
  since: string,
): Promise<RankChangeInput[]> {
  const configs = await db
    .select({ id: rankTrackingConfigs.id })
    .from(rankTrackingConfigs)
    .where(eq(rankTrackingConfigs.projectId, projectId));
  const inputs: RankChangeInput[] = [];
  for (const config of configs) {
    const runs = await db
      .select({ id: rankCheckRuns.id, completedAt: rankCheckRuns.completedAt })
      .from(rankCheckRuns)
      .where(
        and(
          eq(rankCheckRuns.configId, config.id),
          eq(rankCheckRuns.status, "completed"),
        ),
      )
      .orderBy(desc(rankCheckRuns.completedAt))
      .limit(4);
    const latest = runs[0];
    if (!latest?.completedAt || latest.completedAt < since || runs.length < 2) {
      continue;
    }
    const runIds = runs.map((run) => run.id);
    const [snapshots, keywords] = await Promise.all([
      db
        .select({
          runId: rankSnapshots.runId,
          trackingKeywordId: rankSnapshots.trackingKeywordId,
          device: rankSnapshots.device,
          position: rankSnapshots.position,
        })
        .from(rankSnapshots)
        .where(inArray(rankSnapshots.runId, runIds)),
      db
        .select({
          id: rankTrackingKeywords.id,
          keyword: rankTrackingKeywords.keyword,
          searchVolume: rankTrackingKeywords.searchVolume,
        })
        .from(rankTrackingKeywords)
        .where(eq(rankTrackingKeywords.configId, config.id)),
    ]);
    inputs.push({
      projectId,
      keywords,
      runs: reverse(runs).map((run) => ({
        id: run.id,
        snapshots: snapshots
          .filter((snapshot) => snapshot.runId === run.id)
          .map(({ runId: _runId, ...snapshot }) => snapshot),
      })),
    });
  }
  return inputs;
}

async function answersForRun(runId: string): Promise<AiAnswer[]> {
  const observations = await db
    .select({
      id: aiObservations.id,
      promptId: aiObservations.promptId,
      engine: aiObservations.engine,
      status: aiObservations.status,
      answerMarkdown: aiObservations.answerMarkdown,
      prompt: aiPrompts.text,
    })
    .from(aiObservations)
    .innerJoin(aiPrompts, eq(aiPrompts.id, aiObservations.promptId))
    .where(eq(aiObservations.runId, runId));
  if (!observations.length) return [];
  const matches = await db
    .select({
      observationId: aiMatches.observationId,
      domain: aiMatches.domain,
      own: aiMatches.own,
      cited: aiMatches.cited,
    })
    .from(aiMatches)
    .where(
      inArray(
        aiMatches.observationId,
        observations.map((row) => row.id),
      ),
    );
  return observations.map((row) => ({
    promptId: row.promptId,
    prompt: row.prompt,
    engine: row.engine,
    answered: row.status === "completed" && row.answerMarkdown !== null,
    matches: matches
      .filter((match) => match.observationId === row.id)
      .map(({ observationId: _id, ...match }) => match),
  }));
}

/**
 * The project's latest finished AI visibility run (if it started after
 * `since`) and the run before it.
 */
async function recentAiRuns(
  projectId: string,
  since: string,
): Promise<{ current: AiRunAnswers; previous: AiRunAnswers | null } | null> {
  const runs = await db
    .select({ id: aiRuns.id, createdAt: aiRuns.createdAt })
    .from(aiRuns)
    .where(
      and(
        eq(aiRuns.projectId, projectId),
        inArray(aiRuns.status, ["completed", "partial"]),
        gte(aiRuns.createdAt, since),
      ),
    )
    .orderBy(desc(aiRuns.createdAt))
    .limit(1);
  const latest = runs[0];
  if (!latest) return null;
  const [before] = await db
    .select({ id: aiRuns.id })
    .from(aiRuns)
    .where(
      and(
        eq(aiRuns.projectId, projectId),
        inArray(aiRuns.status, ["completed", "partial"]),
      ),
    )
    .orderBy(desc(aiRuns.createdAt))
    .limit(2)
    .then((rows) => rows.slice(1));
  return {
    current: { runId: latest.id, answers: await answersForRun(latest.id) },
    previous: before
      ? { runId: before.id, answers: await answersForRun(before.id) }
      : null,
  };
}

export const ChangeSourceRepository = {
  listWatchedProjects,
  recentRankInputs,
  recentAiRuns,
};

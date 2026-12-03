import { reverse, sortBy } from "remeda";
import { AI_ENGINE_LABELS, type AiEngine } from "@/shared/ai-visibility";
import {
  getIssueDescriptor,
  ISSUE_SEVERITY_ORDER,
  type IssueSeverity,
} from "@/shared/audit-issues";
import type { AlertDraft } from "./types";

// Pure change detectors. Callers load rows and store the drafts; nothing here
// touches the database or the network.

// ---------------------------------------------------------------------------
// Rank tracking
// ---------------------------------------------------------------------------

type RankDevice = "desktop" | "mobile";

/** A tracked keyword: a rank_tracking_keywords row. */
export interface RankKeyword {
  id: string;
  keyword: string;
  /** rank_tracking_keywords.search_volume; null when not fetched yet. */
  searchVolume: number | null;
}

/** A rank_snapshots row. position null means not found in the top 20. */
export interface RankSnapshot {
  trackingKeywordId: string;
  device: RankDevice;
  position: number | null;
}

/** A completed rank_check_runs row with its rank_snapshots. */
export interface RankRun {
  id: string;
  snapshots: RankSnapshot[];
}

export interface RankChangeInput {
  projectId: string;
  /** The config's current keywords. Removed keywords never alert. */
  keywords: RankKeyword[];
  /**
   * Completed runs of one rank_tracking_configs row, oldest first, ending
   * with the run just finalized (run N). Pass at least three; a few more
   * lets subset runs fill in keywords they skipped.
   */
  runs: RankRun[];
}

/** Places `to` is worse than `from`. Falling out of the top 20 is infinite. */
function dropBy(from: number | null, to: number | null) {
  if (from === null) return 0;
  if (to === null) return Number.POSITIVE_INFINITY;
  return to - from;
}

function outsideTop10(position: number | null) {
  return position === null || position > 10;
}

function positionLabel(position: number | null) {
  return position === null ? "not in top 20" : String(position);
}

/**
 * Rank drops that persisted, not one-run SERP noise. Per keyword and device,
 * skipping keywords with search volume below minVolume (unknown volume is
 * kept), the history is run N plus the two latest earlier runs that checked
 * that keyword on that device (N-1, then the baseline N-2). A keyword run N
 * did not check is skipped.
 *
 * - top10_lost (critical): the baseline was in the top 10 and both N-1 and N
 *   are outside it.
 * - rank_drop (warning): N-1 and N are both at least dropThreshold places
 *   worse than the baseline, or N alone is at least 2 x dropThreshold worse
 *   than N-1. Falling out of the top 20 counts as a drop of any size.
 *
 * At most one alert per keyword and device per run, top10_lost first. With
 * only two runs only the single large drop rule applies. A drop that run N-1
 * already raised as a large drop is not raised again at run N.
 */
export function detectRankChanges(
  input: RankChangeInput,
  thresholds: { dropThreshold: number; minVolume: number },
): AlertDraft[] {
  const current = input.runs.at(-1);
  if (!current) return [];
  const threshold = Math.max(1, thresholds.dropThreshold);
  const positionsByRun = reverse(input.runs.slice(0, -1)).map(
    (run) =>
      new Map(
        run.snapshots.map((s) => [
          `${s.trackingKeywordId}:${s.device}`,
          s.position,
        ]),
      ),
  );
  const keywords = new Map(input.keywords.map((k) => [k.id, k]));
  const alerts: AlertDraft[] = [];

  for (const snapshot of current.snapshots) {
    const keyword = keywords.get(snapshot.trackingKeywordId);
    if (!keyword) continue;
    if (
      keyword.searchVolume !== null &&
      keyword.searchVolume < thresholds.minVolume
    ) {
      continue;
    }
    const key = `${keyword.id}:${snapshot.device}`;
    const earlier = positionsByRun
      .filter((positions) => positions.has(key))
      .slice(0, 2)
      .map((positions) => positions.get(key) ?? null);
    if (earlier.length === 0) continue;

    const now = snapshot.position;
    const previous = earlier[0] ?? null;
    let found: {
      type: "rank_drop" | "top10_lost";
      from: number | null;
    } | null = null;

    if (earlier.length === 2) {
      const baseline = earlier[1] ?? null;
      const raisedAtPrevious = dropBy(baseline, previous) >= 2 * threshold;
      if (!raisedAtPrevious) {
        if (
          baseline !== null &&
          baseline <= 10 &&
          outsideTop10(previous) &&
          outsideTop10(now)
        ) {
          found = { type: "top10_lost", from: baseline };
        } else if (
          dropBy(baseline, previous) >= threshold &&
          dropBy(baseline, now) >= threshold
        ) {
          found = { type: "rank_drop", from: baseline };
        }
      }
    }
    if (!found && dropBy(previous, now) >= 2 * threshold) {
      found = { type: "rank_drop", from: previous };
    }
    if (!found) continue;

    const quoted = `"${keyword.keyword}"`;
    const move = `${positionLabel(found.from)} to ${positionLabel(now)}`;
    const history = reverse(earlier).concat(now).map(positionLabel);
    const volume =
      keyword.searchVolume === null
        ? ""
        : ` Search volume ${keyword.searchVolume}.`;
    alerts.push({
      type: found.type,
      severity: found.type === "top10_lost" ? "critical" : "warning",
      title:
        found.type === "top10_lost"
          ? `${quoted} left the top 10: ${move} (${snapshot.device})`
          : `${quoted} dropped ${move} (${snapshot.device})`,
      body: `Last positions: ${history.join(", ")}.${volume}`,
      link: `/p/${input.projectId}/rank-tracking`,
      dedupeKey: `${found.type}:${keyword.id}:${snapshot.device}:${current.id}`,
    });
  }
  return alerts;
}

// ---------------------------------------------------------------------------
// AI visibility
// ---------------------------------------------------------------------------

/**
 * One answer: an ai_observations row, its prompt text from ai_prompts, and
 * its ai_matches rows. The brand is cited when the match with own = true has
 * cited = true; competitor domain D is cited when a match with own = false
 * and domain D has cited = true.
 */
export interface AiAnswer {
  promptId: string;
  /** ai_prompts.text */
  prompt: string;
  engine: AiEngine;
  /** status "completed" and answer_markdown not null. Others are skipped. */
  answered: boolean;
  matches: Array<{ domain: string; own: boolean; cited: boolean }>;
}

/** An ai_runs row with its answers. */
export interface AiRunAnswers {
  runId: string;
  answers: AiAnswer[];
}

export interface AiChangeInput {
  projectId: string;
  /** The run just finalized. */
  current: AiRunAnswers;
  /** The tracker's run before it, or null when there is none. */
  previous: AiRunAnswers | null;
}

function brandCited(answer: AiAnswer) {
  return answer.matches.some((m) => m.own && m.cited);
}

function shortPrompt(prompt: string) {
  return prompt.length > 80 ? `${prompt.slice(0, 77)}...` : prompt;
}

function engineList(engines: AiEngine[]) {
  return engines.map((engine) => AI_ENGINE_LABELS[engine]).join(", ");
}

/**
 * Citation changes between the latest run and the previous one, compared per
 * prompt and engine. Only answered observations count: a failed or empty
 * answer is not a lost citation.
 *
 * - ai_citation_lost (warning): the brand was cited before and is not now.
 * - ai_citation_gained (info): the brand was not cited before and is now.
 * - ai_competitor_new (info): a tracked competitor domain is cited now but
 *   was cited in no answer of the previous run. The domain must have been
 *   tracked in the previous run, so adding a competitor raises nothing.
 *
 * At most one alert per type per prompt per run; the body lists the engines.
 * No previous run, or one with no answers: no alerts.
 */
export function detectAiChanges(input: AiChangeInput): AlertDraft[] {
  if (!input.previous) return [];
  const before = input.previous.answers.filter((a) => a.answered);
  if (before.length === 0) return [];

  const beforeByPair = new Map(
    before.map((a) => [`${a.promptId}:${a.engine}`, a]),
  );
  const competitorsBefore = before.flatMap((a) =>
    a.matches.filter((m) => !m.own),
  );
  const trackedBefore = new Set(competitorsBefore.map((m) => m.domain));
  const citedBefore = new Set(
    competitorsBefore.filter((m) => m.cited).map((m) => m.domain),
  );

  const byPrompt = new Map<
    string,
    {
      prompt: string;
      lost: AiEngine[];
      gained: AiEngine[];
      competitors: Map<string, AiEngine[]>;
    }
  >();
  for (const answer of input.current.answers) {
    if (!answer.answered) continue;
    let entry = byPrompt.get(answer.promptId);
    if (!entry) {
      entry = {
        prompt: answer.prompt,
        lost: [],
        gained: [],
        competitors: new Map(),
      };
      byPrompt.set(answer.promptId, entry);
    }
    const previous = beforeByPair.get(`${answer.promptId}:${answer.engine}`);
    if (previous) {
      const was = brandCited(previous);
      const is = brandCited(answer);
      if (was && !is) entry.lost.push(answer.engine);
      if (!was && is) entry.gained.push(answer.engine);
    }
    for (const match of answer.matches) {
      if (
        match.own ||
        !match.cited ||
        !trackedBefore.has(match.domain) ||
        citedBefore.has(match.domain)
      ) {
        continue;
      }
      const engines = entry.competitors.get(match.domain) ?? [];
      if (!engines.includes(answer.engine)) engines.push(answer.engine);
      entry.competitors.set(match.domain, engines);
    }
  }

  const runId = input.current.runId;
  const alerts: AlertDraft[] = [];
  for (const [promptId, entry] of byPrompt) {
    const link = `/p/${input.projectId}/ai-visibility/prompts/${promptId}`;
    const quoted = `"${shortPrompt(entry.prompt)}"`;
    if (entry.lost.length > 0) {
      alerts.push({
        type: "ai_citation_lost",
        severity: "warning",
        title: `No longer cited for ${quoted}`,
        body: `Engines: ${engineList(entry.lost)}.`,
        link,
        dedupeKey: `ai_citation_lost:${promptId}:${runId}`,
      });
    }
    if (entry.gained.length > 0) {
      alerts.push({
        type: "ai_citation_gained",
        severity: "info",
        title: `Now cited for ${quoted}`,
        body: `Engines: ${engineList(entry.gained)}.`,
        link,
        dedupeKey: `ai_citation_gained:${promptId}:${runId}`,
      });
    }
    if (entry.competitors.size > 0) {
      const domains = [...entry.competitors.keys()];
      alerts.push({
        type: "ai_competitor_new",
        severity: "info",
        title: `${domains.join(", ")} now cited for ${quoted}`,
        body: [...entry.competitors]
          .map(([domain, engines]) => `${domain}: ${engineList(engines)}.`)
          .join(" "),
        link,
        dedupeKey: `ai_competitor_new:${promptId}:${runId}`,
      });
    }
  }
  return alerts;
}

// ---------------------------------------------------------------------------
// Backlinks
// ---------------------------------------------------------------------------

function listWithMore(items: string[], max: number) {
  const shown = items.slice(0, max).join(", ");
  return items.length > max ? `${shown} +${items.length - max} more` : shown;
}

function domainsWord(count: number) {
  return count === 1 ? "domain" : "domains";
}

/**
 * Referring domain changes from one backlink monitor run (new and lost rows
 * of backlink_monitor_domains). One backlinks_lost (warning) alert when any
 * domain was lost and one backlinks_new (info) when any is new, each listing
 * up to 10 domains. runDate (YYYY-MM-DD) makes one alert per run day.
 */
export function detectBacklinkChanges(input: {
  projectId: string;
  newDomains: string[];
  lostDomains: string[];
  runDate: string;
}): AlertDraft[] {
  const link = `/p/${input.projectId}/backlinks`;
  const lost = [...new Set(input.lostDomains)];
  const added = [...new Set(input.newDomains)];
  const alerts: AlertDraft[] = [];
  if (lost.length > 0) {
    alerts.push({
      type: "backlinks_lost",
      severity: "warning",
      title: `Lost ${lost.length} referring ${domainsWord(lost.length)}`,
      body: listWithMore(lost, 10),
      link,
      dedupeKey: `backlinks_lost:${input.runDate}`,
    });
  }
  if (added.length > 0) {
    alerts.push({
      type: "backlinks_new",
      severity: "info",
      title: `${added.length} new referring ${domainsWord(added.length)}`,
      body: listWithMore(added, 10),
      link,
      dedupeKey: `backlinks_new:${input.runDate}`,
    });
  }
  return alerts;
}

// ---------------------------------------------------------------------------
// Site audit
// ---------------------------------------------------------------------------

/**
 * Pages per issue type in one audit: audit_issues grouped by issue_type and
 * severity, as getIssueTypePageCountsForAudit returns them.
 */
export interface AuditIssueCount {
  issueType: string;
  severity: IssueSeverity;
  pages: number;
}

export interface AuditChangeInput {
  projectId: string;
  /** The audit that just completed. */
  current: { auditId: string; issues: AuditIssueCount[] };
  /** The project's completed audit before it, or null. */
  previous: { auditId: string; issues: AuditIssueCount[] } | null;
}

/**
 * New issue types at the worst severity in the latest audit. Takes the
 * highest severity present in the current audit and alerts on issue types at
 * that severity that the previous audit did not have at that severity. One
 * audit_new_critical alert per audit listing up to 5 types, most pages
 * first. Its severity is that level: critical, or warning when the audit has
 * no critical issues. Info-only audits and a missing previous audit raise
 * nothing.
 */
export function detectAuditChanges(input: AuditChangeInput): AlertDraft[] {
  if (!input.previous) return [];
  const issues = input.current.issues.filter((i) => i.pages > 0);
  if (issues.length === 0) return [];
  const worst = issues.reduce(
    (level, issue) =>
      ISSUE_SEVERITY_ORDER[issue.severity] < ISSUE_SEVERITY_ORDER[level]
        ? issue.severity
        : level,
    "info" as IssueSeverity,
  );
  if (worst === "info") return [];

  const hadBefore = new Set(
    input.previous.issues
      .filter((i) => i.severity === worst && i.pages > 0)
      .map((i) => i.issueType),
  );
  const fresh = sortBy(
    issues.filter((i) => i.severity === worst && !hadBefore.has(i.issueType)),
    [(i) => i.pages, "desc"],
  );
  if (fresh.length === 0) return [];

  const lines = fresh.map((issue) => {
    const title = getIssueDescriptor(issue.issueType)?.title ?? issue.issueType;
    return `${title} (${issue.pages} ${issue.pages === 1 ? "page" : "pages"})`;
  });
  const kinds = fresh.length === 1 ? "issue type" : "issue types";
  return [
    {
      type: "audit_new_critical",
      severity: worst,
      title: `${fresh.length} new ${worst} ${kinds} in the latest audit`,
      body: listWithMore(lines, 5),
      link: `/p/${input.projectId}/audit?auditId=${input.current.auditId}`,
      dedupeKey: `audit_new_critical:${input.current.auditId}`,
    },
  ];
}

import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { ReportService } from "@/server/features/reports/services/ReportService";
import { AlertService } from "@/server/features/alerts/services/AlertService";
import {
  AlertRepository,
  type AlertEventRow,
} from "@/server/features/alerts/repositories/AlertRepository";
import { ContentRepository } from "@/server/features/content/repositories/ContentRepository";
import { monthStart } from "@/server/features/content/services/schedule";

// Every Monday: a one-page report of what changed in the past week, built
// from data only (no model call, so it costs nothing), saved with the
// project's reports, and linked in Slack. It doubles as a heartbeat: a
// Monday with no digest means the autopilot isn't running.

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DIGEST_HOUR_UTC = 7;

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const SECTIONS: { title: string; types: string[] }[] = [
  { title: "Rankings", types: ["rank_drop", "top10_lost"] },
  {
    title: "AI answers",
    types: ["ai_citation_lost", "ai_citation_gained", "ai_competitor_new"],
  },
  { title: "Backlinks", types: ["backlinks_lost", "backlinks_new"] },
  { title: "Site audit", types: ["audit_new_critical"] },
  {
    title: "Autopilot health",
    types: [
      "autopilot_failure",
      "budget_reached",
      "dfs_balance_low",
      "cms_out_of_sync",
    ],
  },
];

function eventList(events: AlertEventRow[]): string {
  if (!events.length) return "<p>No changes.</p>";
  return `<ul>${events
    .map(
      (event) =>
        `<li><strong>${escapeHtml(event.title)}</strong>${event.body ? `<br>${escapeHtml(event.body)}` : ""}</li>`,
    )
    .join("")}</ul>`;
}

export function renderDigestHtml(input: {
  projectName: string;
  weekOf: string;
  events: AlertEventRow[];
  published: { title: string; url: string | null }[];
  waiting: number;
  scheduled: number;
  spentThisMonthUsd: number;
}): string {
  const sections = SECTIONS.map(
    (section) =>
      `<h2>${section.title}</h2>${eventList(input.events.filter((event) => section.types.includes(event.type)))}`,
  ).join("\n");
  const published = input.published.length
    ? `<ul>${input.published
        .map((post) =>
          post.url
            ? `<li><a href="${escapeHtml(post.url)}" target="_blank" rel="noopener">${escapeHtml(post.title)}</a></li>`
            : `<li>${escapeHtml(post.title)}</li>`,
        )
        .join("")}</ul>`
    : "<p>Nothing published this week.</p>";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(input.projectName)}: week of ${input.weekOf}</title>
<style>body{font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;max-width:760px;margin:32px auto;padding:0 16px;color:#0f172a}h1{font-size:24px}h2{font-size:17px;margin-top:28px;border-bottom:1px solid #e2e8f0;padding-bottom:4px}.stats{display:flex;gap:24px;flex-wrap:wrap}.stat b{display:block;font-size:22px}</style></head>
<body><h1>${escapeHtml(input.projectName)}: week of ${input.weekOf}</h1>
<div class="stats"><div class="stat"><b>${input.published.length}</b>posts published</div><div class="stat"><b>${input.waiting}</b>drafts waiting for review</div><div class="stat"><b>${input.scheduled}</b>posts scheduled</div><div class="stat"><b>${input.spentThisMonthUsd.toFixed(2)} USD</b>model spend this month</div></div>
<h2>Content shipped</h2>${published}
${sections}
<p style="color:#64748b;margin-top:32px">Made by geo-autopilot from the past 7 days of data. No AI was used to write this report.</p>
</body></html>`;
}

async function buildDigest(
  project: { projectId: string; organizationId: string },
  now: Date,
) {
  const since = new Date(now.getTime() - WEEK_MS).toISOString();
  const [info, events, items, spent] = await Promise.all([
    ProjectRepository.getProjectForOrganization(
      project.projectId,
      project.organizationId,
    ),
    AlertRepository.listEvents(project.projectId, 200),
    ContentRepository.listItems(project.projectId, { limit: 200 }),
    ContentRepository.costSince(
      project.projectId,
      monthStart(now).toISOString(),
    ),
  ]);
  const weekOf = since.slice(0, 10);
  const html = renderDigestHtml({
    projectName: info?.name ?? "Project",
    weekOf,
    events: events.filter(
      (event) => event.createdAt >= since && event.type !== "digest_ready",
    ),
    published: items
      .filter((item) => item.publishedAt && item.publishedAt >= since)
      .map((item) => ({ title: item.title ?? item.keyword, url: item.cmsUrl })),
    waiting: items.filter((item) => item.status === "in_cms_draft").length,
    scheduled: items.filter((item) => item.status === "scheduled").length,
    spentThisMonthUsd: spent,
  });
  const saved = await ReportService.saveReport({
    projectId: project.projectId,
    organizationId: project.organizationId,
    title: `Weekly SEO and GEO digest, week of ${weekOf}`,
    summary: `What changed for ${info?.name ?? "the project"} in the week of ${weekOf}: rankings, AI answers, backlinks, audits and content.`,
    html,
    skill: "weekly-digest",
    createdBy: "geo-autopilot",
    createdByUserId: "system",
  });
  return { reportId: saved.reportId, weekOf };
}

/** Mondays from 07:00 UTC, once a week per project that wants it. */
export async function runWeeklyDigests(now: Date) {
  if (now.getUTCDay() !== 1 || now.getUTCHours() < DIGEST_HOUR_UTC) return;
  for (const project of await AlertRepository.listEnabledChannels()) {
    const channel = await AlertRepository.getChannel(project.projectId);
    if (!channel?.weeklyDigest) continue;
    if (
      channel.lastDigestAt &&
      now.getTime() - new Date(channel.lastDigestAt).getTime() <
        WEEK_MS - 60 * 60 * 1000
    ) {
      continue;
    }
    try {
      const { reportId, weekOf } = await buildDigest(project, now);
      await AlertRepository.markDigestSent(
        project.projectId,
        now.toISOString(),
      );
      await AlertService.raise({
        ...project,
        alerts: [
          {
            type: "digest_ready",
            severity: "info",
            title: `Your weekly SEO and GEO digest, week of ${weekOf}`,
            body: "Rankings, AI answers, backlinks, audits and content from the past 7 days.",
            link: `/p/${project.projectId}/reports/${reportId}`,
            dedupeKey: `digest:${weekOf}`,
          },
        ],
      });
    } catch (error) {
      console.warn(`[digest] failed for ${project.projectId}`, error);
    }
  }
}

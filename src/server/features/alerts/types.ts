export type AlertType =
  | "draft_ready"
  | "autopilot_failure"
  | "budget_reached"
  | "dfs_balance_low"
  | "rank_drop"
  | "top10_lost"
  | "ai_citation_lost"
  | "ai_citation_gained"
  | "ai_competitor_new"
  | "backlinks_lost"
  | "backlinks_new"
  | "audit_new_critical"
  | "digest_ready"
  | "cms_out_of_sync";

/** One per notify* column on alert_channels. */
export type AlertGroup =
  | "content"
  | "health"
  | "rank"
  | "ai"
  | "backlinks"
  | "audit";

export type AlertSeverity = "info" | "warning" | "critical";

/**
 * An alert before it is stored. It maps one to one onto an alert_events row:
 * the row adds id, projectId, organizationId, sentAt, sendError, createdAt.
 */
export interface AlertDraft {
  type: AlertType;
  severity: AlertSeverity;
  /** One line, e.g. "best crm for freelancers" dropped 11 to 19 (desktop). */
  title: string;
  /** Short plain text, may be "". */
  body: string;
  /** App-relative path like "/p/{projectId}/rank-tracking", or null. */
  link: string | null;
  /** Stable: the same change never alerts twice (unique per project). */
  dedupeKey: string;
}

const ALERT_GROUPS: Record<AlertType, AlertGroup> = {
  draft_ready: "content",
  cms_out_of_sync: "content",
  autopilot_failure: "health",
  budget_reached: "health",
  dfs_balance_low: "health",
  // The weekly digest is also gated by alert_channels.weekly_digest.
  digest_ready: "health",
  rank_drop: "rank",
  top10_lost: "rank",
  ai_citation_lost: "ai",
  ai_citation_gained: "ai",
  ai_competitor_new: "ai",
  backlinks_lost: "backlinks",
  backlinks_new: "backlinks",
  audit_new_critical: "audit",
};

/** Which alert_channels notify* switch decides whether this type is sent. */
export function alertGroup(type: AlertType): AlertGroup {
  return ALERT_GROUPS[type];
}

import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization } from "./better-auth-schema";
import { projects } from "./app.schema";

// Postgres twin of src/db/autopilot.schema.ts (schema-parity.test.ts checks
// they match). See src/db/pg/app.schema.ts for why timestamps are ISO text.

const now = sql`to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The CMS a project's drafts go to. One per project. */
export const cmsConnections = pgTable(
  "cms_connections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider", {
      enum: ["wordpress", "ghost", "webflow"],
    }).notNull(),
    // Origin of the site (WordPress, Ghost) or "https://api.webflow.com".
    baseUrl: text("base_url").notNull(),
    // Encrypted with BETTER_AUTH_SECRET; never sent to the browser.
    credentials: text("credentials").notNull(),
    // Webflow only: the site and CMS collection that hold posts.
    siteId: text("site_id"),
    collectionId: text("collection_id"),
    defaultAuthor: text("default_author"),
    defaultCategory: text("default_category"),
    // What the last verify found the connected account can accept.
    supportsSchema: boolean("supports_schema")
      .notNull()
      .default(false),
    supportsMeta: boolean("supports_meta")
      .notNull()
      .default(false),
    supportsTables: boolean("supports_tables")
      .notNull()
      .default(true),
    lastVerifiedAt: text("last_verified_at"),
    lastVerifyError: text("last_verify_error"),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("cms_connections_project_idx").on(table.projectId),
    index("cms_connections_organization_idx").on(table.organizationId),
  ],
);

/** Where a project's alerts go, and which ones it wants. One per project. */
export const alertChannels = pgTable(
  "alert_channels",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // Encrypted. Must be an https://hooks.slack.com/ URL.
    slackWebhookUrl: text("slack_webhook_url").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    // Set when Slack says the webhook is gone; cleared by a new URL.
    disabledReason: text("disabled_reason"),
    notifyContent: boolean("notify_content")
      .notNull()
      .default(true),
    notifyHealth: boolean("notify_health")
      .notNull()
      .default(true),
    notifyRank: boolean("notify_rank")
      .notNull()
      .default(true),
    notifyAi: boolean("notify_ai").notNull().default(true),
    notifyBacklinks: boolean("notify_backlinks")
      .notNull()
      .default(true),
    notifyAudit: boolean("notify_audit")
      .notNull()
      .default(true),
    weeklyDigest: boolean("weekly_digest")
      .notNull()
      .default(true),
    rankDropThreshold: integer("rank_drop_threshold").notNull().default(5),
    rankMinVolume: integer("rank_min_volume").notNull().default(50),
    dailyCap: integer("daily_cap").notNull().default(20),
    balanceThresholdUsd: doublePrecision("balance_threshold_usd").notNull().default(5),
    lastDigestAt: text("last_digest_at"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("alert_channels_project_idx").on(table.projectId),
    index("alert_channels_organization_idx").on(table.organizationId),
  ],
);

/** Every alert the autopilot raised, sent or not. Also the in-app feed. */
export const alertEvents = pgTable(
  "alert_events",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    severity: text("severity", { enum: ["info", "warning", "critical"] })
      .notNull()
      .default("info"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    // The same change is never raised twice.
    dedupeKey: text("dedupe_key").notNull(),
    sentAt: text("sent_at"),
    sendError: text("send_error"),
    createdAt: text("created_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("alert_events_project_dedupe_idx").on(
      table.projectId,
      table.dedupeKey,
    ),
    index("alert_events_project_created_idx").on(
      table.projectId,
      table.createdAt,
    ),
  ],
);

/** A project's content autopilot settings. One per project. */
export const contentAutopilot = pgTable(
  "content_autopilot",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    // Pause every autopilot job for this project (content, audits, links).
    paused: boolean("paused").notNull().default(false),
    postsPerWeek: integer("posts_per_week").notNull().default(2),
    timezone: text("timezone").notNull().default("UTC"),
    publishHour: integer("publish_hour").notNull().default(9),
    monthlyBudgetUsd: doublePrecision("monthly_budget_usd").notNull().default(20),
    authorName: text("author_name"),
    authorBio: text("author_bio"),
    useSavedKeywords: boolean("use_saved_keywords")
      .notNull()
      .default(true),
    useSearchConsole: boolean("use_search_console")
      .notNull()
      .default(true),
    useAiPrompts: boolean("use_ai_prompts")
      .notNull()
      .default(true),
    nextRunAt: text("next_run_at"),
    lastRunAt: text("last_run_at"),
    lastSkipReason: text("last_skip_reason"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("content_autopilot_project_idx").on(table.projectId),
    index("content_autopilot_due_idx").on(table.enabled, table.nextRunAt),
  ],
);

/** One post the autopilot is working on, from pick to published. */
export const contentItems = pgTable(
  "content_items",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    keyword: text("keyword").notNull(),
    // Lowercased, collapsed whitespace: one item per topic per project.
    normalizedKeyword: text("normalized_keyword").notNull(),
    source: text("source", {
      enum: ["saved_keyword", "search_console", "ai_prompt", "manual"],
    }).notNull(),
    reason: text("reason").notNull().default(""),
    status: text("status", {
      enum: [
        "queued",
        "researching",
        "drafted",
        "in_cms_draft",
        "approved",
        "scheduled",
        "published",
        "rejected",
        "failed",
      ],
    })
      .notNull()
      .default("queued"),
    title: text("title"),
    metaDescription: text("meta_description"),
    briefMd: text("brief_md"),
    draftHtml: text("draft_html"),
    jsonLd: text("json_ld"),
    // The quality gate's last result, as shown on the review card.
    gateReport: text("gate_report"),
    needsImage: boolean("needs_image")
      .notNull()
      .default(true),
    attempts: integer("attempts").notNull().default(0),
    cmsPostId: text("cms_post_id"),
    cmsUrl: text("cms_url"),
    cmsEditUrl: text("cms_edit_url"),
    scheduledFor: text("scheduled_for"),
    publishedAt: text("published_at"),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    failureReason: text("failure_reason"),
    rejectionReason: text("rejection_reason"),
    decidedByUserId: text("decided_by_user_id"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("content_items_project_keyword_idx").on(
      table.projectId,
      table.normalizedKeyword,
    ),
    index("content_items_project_status_idx").on(
      table.projectId,
      table.status,
    ),
  ],
);

/** The pages a content item was researched from. Every citation must be one. */
export const contentItemSources = pgTable(
  "content_item_sources",
  {
    id: text("id").primaryKey(),
    contentItemId: text("content_item_id")
      .notNull()
      .references(() => contentItems.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    title: text("title"),
    kind: text("kind", { enum: ["serp", "ai_cited"] }).notNull(),
    createdAt: text("created_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("content_item_sources_item_url_idx").on(
      table.contentItemId,
      table.url,
    ),
  ],
);

/** Install-wide autopilot health: one row, id 1. */
export const autopilotState = pgTable("autopilot_state", {
  id: integer("id").primaryKey(),
  lastTickAt: text("last_tick_at"),
  lastBalanceCheckAt: text("last_balance_check_at"),
  lastBalanceUsd: doublePrecision("last_balance_usd"),
});

/** Recurring site audits. One per project. */
export const auditSchedules = pgTable(
  "audit_schedules",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    interval: text("interval", { enum: ["weekly", "monthly"] })
      .notNull()
      .default("weekly"),
    maxPages: integer("max_pages").notNull().default(100),
    nextRunAt: text("next_run_at"),
    lastAuditId: text("last_audit_id"),
    lastSkipReason: text("last_skip_reason"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("audit_schedules_project_idx").on(table.projectId),
    index("audit_schedules_due_idx").on(table.enabled, table.nextRunAt),
  ],
);

/** Weekly backlink monitoring. One per project. */
export const backlinkMonitors = pgTable(
  "backlink_monitors",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(true),
    nextRunAt: text("next_run_at"),
    lastRunAt: text("last_run_at"),
    lastSkipReason: text("last_skip_reason"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("backlink_monitors_project_idx").on(table.projectId),
    index("backlink_monitors_due_idx").on(table.enabled, table.nextRunAt),
  ],
);

/** Referring domains seen by the monitor, to spot new and lost ones. */
export const backlinkMonitorDomains = pgTable(
  "backlink_monitor_domains",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    firstSeenAt: text("first_seen_at").notNull().default(now),
    lastSeenAt: text("last_seen_at").notNull().default(now),
    lostAt: text("lost_at"),
  },
  (table) => [
    uniqueIndex("backlink_monitor_domains_project_domain_idx").on(
      table.projectId,
      table.domain,
    ),
  ],
);

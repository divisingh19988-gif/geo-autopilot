CREATE TABLE IF NOT EXISTS `alert_channels` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`slack_webhook_url` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`disabled_reason` text,
	`notify_content` integer DEFAULT true NOT NULL,
	`notify_health` integer DEFAULT true NOT NULL,
	`notify_rank` integer DEFAULT true NOT NULL,
	`notify_ai` integer DEFAULT true NOT NULL,
	`notify_backlinks` integer DEFAULT true NOT NULL,
	`notify_audit` integer DEFAULT true NOT NULL,
	`weekly_digest` integer DEFAULT true NOT NULL,
	`rank_drop_threshold` integer DEFAULT 5 NOT NULL,
	`rank_min_volume` integer DEFAULT 50 NOT NULL,
	`daily_cap` integer DEFAULT 20 NOT NULL,
	`balance_threshold_usd` real DEFAULT 5 NOT NULL,
	`last_digest_at` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `alert_channels_project_idx` ON `alert_channels` (`project_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `alert_channels_organization_idx` ON `alert_channels` (`organization_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `alert_events` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`type` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`link` text,
	`dedupe_key` text NOT NULL,
	`sent_at` text,
	`send_error` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `alert_events_project_dedupe_idx` ON `alert_events` (`project_id`,`dedupe_key`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `alert_events_project_created_idx` ON `alert_events` (`project_id`,`created_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `audit_schedules` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`interval` text DEFAULT 'weekly' NOT NULL,
	`max_pages` integer DEFAULT 100 NOT NULL,
	`next_run_at` text,
	`last_audit_id` text,
	`last_skip_reason` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `audit_schedules_project_idx` ON `audit_schedules` (`project_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `audit_schedules_due_idx` ON `audit_schedules` (`enabled`,`next_run_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `autopilot_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_tick_at` text,
	`last_balance_check_at` text,
	`last_balance_usd` real
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `backlink_monitor_domains` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`domain` text NOT NULL,
	`first_seen_at` text DEFAULT (current_timestamp) NOT NULL,
	`last_seen_at` text DEFAULT (current_timestamp) NOT NULL,
	`lost_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `backlink_monitor_domains_project_domain_idx` ON `backlink_monitor_domains` (`project_id`,`domain`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `backlink_monitors` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`next_run_at` text,
	`last_run_at` text,
	`last_skip_reason` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `backlink_monitors_project_idx` ON `backlink_monitors` (`project_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `backlink_monitors_due_idx` ON `backlink_monitors` (`enabled`,`next_run_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `cms_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`provider` text NOT NULL,
	`base_url` text NOT NULL,
	`credentials` text NOT NULL,
	`site_id` text,
	`collection_id` text,
	`default_author` text,
	`default_category` text,
	`supports_schema` integer DEFAULT false NOT NULL,
	`supports_meta` integer DEFAULT false NOT NULL,
	`supports_tables` integer DEFAULT true NOT NULL,
	`last_verified_at` text,
	`last_verify_error` text,
	`created_by_user_id` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `cms_connections_project_idx` ON `cms_connections` (`project_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `cms_connections_organization_idx` ON `cms_connections` (`organization_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `content_autopilot` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`paused` integer DEFAULT false NOT NULL,
	`posts_per_week` integer DEFAULT 2 NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`publish_hour` integer DEFAULT 9 NOT NULL,
	`monthly_budget_usd` real DEFAULT 20 NOT NULL,
	`author_name` text,
	`author_bio` text,
	`use_saved_keywords` integer DEFAULT true NOT NULL,
	`use_search_console` integer DEFAULT true NOT NULL,
	`use_ai_prompts` integer DEFAULT true NOT NULL,
	`next_run_at` text,
	`last_run_at` text,
	`last_skip_reason` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `content_autopilot_project_idx` ON `content_autopilot` (`project_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `content_autopilot_due_idx` ON `content_autopilot` (`enabled`,`next_run_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `content_item_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`content_item_id` text NOT NULL,
	`url` text NOT NULL,
	`title` text,
	`kind` text NOT NULL,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`content_item_id`) REFERENCES `content_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `content_item_sources_item_url_idx` ON `content_item_sources` (`content_item_id`,`url`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `content_items` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`keyword` text NOT NULL,
	`normalized_keyword` text NOT NULL,
	`source` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`title` text,
	`meta_description` text,
	`brief_md` text,
	`draft_html` text,
	`json_ld` text,
	`gate_report` text,
	`needs_image` integer DEFAULT true NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`cms_post_id` text,
	`cms_url` text,
	`cms_edit_url` text,
	`scheduled_for` text,
	`published_at` text,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`failure_reason` text,
	`rejection_reason` text,
	`decided_by_user_id` text,
	`created_at` text DEFAULT (current_timestamp) NOT NULL,
	`updated_at` text DEFAULT (current_timestamp) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`organization_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `content_items_project_keyword_idx` ON `content_items` (`project_id`,`normalized_keyword`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `content_items_project_status_idx` ON `content_items` (`project_id`,`status`);
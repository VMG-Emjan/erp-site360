CREATE TABLE `automation_period_locks` (
	`rule_id` text NOT NULL,
	`period` text NOT NULL,
	`run_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `automation_period_locks_unique` ON `automation_period_locks` (`rule_id`,`period`);--> statement-breakpoint
CREATE TABLE `automation_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`direction` text DEFAULT 'income' NOT NULL,
	`target_type` text DEFAULT 'all-units' NOT NULL,
	`target_ref` text DEFAULT '' NOT NULL,
	`category` text DEFAULT 'Aidat' NOT NULL,
	`base_amount` real DEFAULT 0 NOT NULL,
	`use_share_ratio` integer DEFAULT false NOT NULL,
	`index_id` text,
	`rate_mode` text DEFAULT 'none' NOT NULL,
	`manual_rate` real DEFAULT 0 NOT NULL,
	`rounding` text DEFAULT 'none' NOT NULL,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`day_of_month` integer DEFAULT 1 NOT NULL,
	`start_period` text NOT NULL,
	`end_period` text,
	`description_template` text DEFAULT '{donem} {kural}' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`index_id`) REFERENCES `index_definitions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `automation_rules_status_idx` ON `automation_rules` (`status`);--> statement-breakpoint
CREATE TABLE `automation_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`rule_id` text NOT NULL,
	`rule_name` text DEFAULT '' NOT NULL,
	`period` text NOT NULL,
	`trigger` text DEFAULT 'schedule' NOT NULL,
	`status` text DEFAULT 'success' NOT NULL,
	`entry_count` integer DEFAULT 0 NOT NULL,
	`total_amount` real DEFAULT 0 NOT NULL,
	`unit_amount` real DEFAULT 0 NOT NULL,
	`applied_rate` real DEFAULT 0 NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`started_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`finished_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`reversed_at` text,
	`reversed_reason` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `automation_runs_rule_idx` ON `automation_runs` (`rule_id`);--> statement-breakpoint
CREATE INDEX `automation_runs_period_idx` ON `automation_runs` (`period`);--> statement-breakpoint
CREATE TABLE `index_definitions` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'published' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_definitions_code_unique` ON `index_definitions` (`code`);--> statement-breakpoint
CREATE TABLE `index_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`index_id` text NOT NULL,
	`period` text NOT NULL,
	`rate` real NOT NULL,
	`source` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`index_id`) REFERENCES `index_definitions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `index_rates_index_period_unique` ON `index_rates` (`index_id`,`period`);--> statement-breakpoint
CREATE TABLE `ledger_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text,
	`rule_id` text,
	`unit_id` text,
	`counterparty` text DEFAULT '' NOT NULL,
	`direction` text NOT NULL,
	`category` text NOT NULL,
	`period` text NOT NULL,
	`amount` real NOT NULL,
	`paid_amount` real DEFAULT 0 NOT NULL,
	`due_date` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`source` text DEFAULT 'automation' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ledger_entries_period_idx` ON `ledger_entries` (`period`);--> statement-breakpoint
CREATE INDEX `ledger_entries_unit_idx` ON `ledger_entries` (`unit_id`);--> statement-breakpoint
CREATE INDEX `ledger_entries_run_idx` ON `ledger_entries` (`run_id`);--> statement-breakpoint
CREATE INDEX `ledger_entries_status_idx` ON `ledger_entries` (`status`);--> statement-breakpoint
CREATE TABLE `system_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `units` (
	`id` text PRIMARY KEY NOT NULL,
	`site_name` text DEFAULT 'Esma Caddesi Sitesi' NOT NULL,
	`block` text NOT NULL,
	`door_no` text NOT NULL,
	`resident_name` text NOT NULL,
	`resident_role` text DEFAULT 'Malik' NOT NULL,
	`dues_group` text DEFAULT 'Standart' NOT NULL,
	`share_ratio` real DEFAULT 1 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `units_block_door_unique` ON `units` (`block`,`door_no`);
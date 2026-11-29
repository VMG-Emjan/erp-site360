-- Çok kiracılı geçiş.
--
-- drizzle-kit çıktısı elle düzeltilmiştir; iki üretilen ifade SQLite'ta
-- çalışmaz ve düzeltilmeseydi tüm migration ilk satırda düşerdi:
--
--  1. `ALTER TABLE ... ADD COLUMN site_id text NOT NULL` (default'suz) SQLite
--     tarafından tablo boş olsa bile reddedilir. Bu yüzden kolonlar SQL
--     düzeyinde DEFAULT '' ile eklenir, ardından mevcut satırlar eski
--     kiracıya taşınır. Şemadaki (TypeScript) tanım kasten default'suz
--     kalır: böylece INSERT tipi site_id istemeye devam eder ve kiracısız
--     yazma derlemede yakalanır.
--  2. system_state yeniden kurulurken üretilen INSERT, eski tabloda henüz
--     bulunmayan site_id kolonunu okuyordu. Sabit '_platform' ile değiştirildi.

CREATE TABLE `tenants` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`status` text DEFAULT 'trial' NOT NULL,
	`plan` text DEFAULT 'starter' NOT NULL,
	`contact_name` text DEFAULT '' NOT NULL,
	`contact_email` text DEFAULT '' NOT NULL,
	`contact_phone` text DEFAULT '' NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tenants_slug_unique` ON `tenants` (`slug`);--> statement-breakpoint
CREATE INDEX `tenants_status_idx` ON `tenants` (`status`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`site_id` text NOT NULL,
	`email` text NOT NULL,
	`display_name` text DEFAULT '' NOT NULL,
	`role` text DEFAULT 'tenant_user' NOT NULL,
	`password_hash` text DEFAULT '' NOT NULL,
	`password_salt` text DEFAULT '' NOT NULL,
	`password_iterations` integer DEFAULT 210000 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`last_login_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_site_idx` ON `users` (`site_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`site_id` text NOT NULL,
	`role` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE INDEX `sessions_expires_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
INSERT OR IGNORE INTO `tenants` (`id`, `name`, `slug`, `status`, `plan`, `city`, `note`)
VALUES ('tnt_legacy_demo', 'Esma Caddesi Sitesi', 'esma-caddesi', 'active', 'starter', 'Ankara', 'Cok kiracili gecisten once var olan kayitlarin sahibi.');--> statement-breakpoint
DROP INDEX `index_definitions_code_unique`;--> statement-breakpoint
ALTER TABLE `index_definitions` ADD `site_id` text DEFAULT '_platform' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `index_definitions_site_code_unique` ON `index_definitions` (`site_id`,`code`);--> statement-breakpoint
DROP INDEX `units_block_door_unique`;--> statement-breakpoint
ALTER TABLE `units` ADD `site_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `units` SET `site_id` = 'tnt_legacy_demo' WHERE `site_id` = '';--> statement-breakpoint
CREATE UNIQUE INDEX `units_site_block_door_unique` ON `units` (`site_id`,`block`,`door_no`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_system_state` (
	`site_id` text DEFAULT '_platform' NOT NULL,
	`key` text NOT NULL,
	`value` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_system_state`("site_id", "key", "value", "updated_at") SELECT 'tnt_legacy_demo', "key", "value", "updated_at" FROM `system_state`;--> statement-breakpoint
DROP TABLE `system_state`;--> statement-breakpoint
ALTER TABLE `__new_system_state` RENAME TO `system_state`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `system_state_site_key_unique` ON `system_state` (`site_id`,`key`);--> statement-breakpoint
ALTER TABLE `automation_period_locks` ADD `site_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `automation_period_locks` SET `site_id` = 'tnt_legacy_demo' WHERE `site_id` = '';--> statement-breakpoint
ALTER TABLE `automation_rules` ADD `site_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `automation_rules` SET `site_id` = 'tnt_legacy_demo' WHERE `site_id` = '';--> statement-breakpoint
CREATE INDEX `automation_rules_site_idx` ON `automation_rules` (`site_id`);--> statement-breakpoint
ALTER TABLE `automation_runs` ADD `site_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `automation_runs` SET `site_id` = 'tnt_legacy_demo' WHERE `site_id` = '';--> statement-breakpoint
CREATE INDEX `automation_runs_site_idx` ON `automation_runs` (`site_id`);--> statement-breakpoint
ALTER TABLE `index_rates` ADD `site_id` text DEFAULT '_platform' NOT NULL;--> statement-breakpoint
ALTER TABLE `ledger_entries` ADD `site_id` text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE `ledger_entries` SET `site_id` = 'tnt_legacy_demo' WHERE `site_id` = '';--> statement-breakpoint
CREATE INDEX `ledger_entries_site_idx` ON `ledger_entries` (`site_id`);

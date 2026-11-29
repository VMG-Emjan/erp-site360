import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Site360 çok kiracılı (multi-tenant) şema.
 *
 * Tüm birincil anahtarlar uygulama tarafında üretilen UUID metinleridir.
 * Sebep: D1'de çoklu ifade atomikliği yalnızca `db.batch()` ile sağlanır ve
 * batch içinde `RETURNING id` sonucunu bir sonraki ifadeye taşıyamayız.
 * Kimlikleri önceden üretmek, bir tahakkuk çalıştırmasının tüm kayıtlarını
 * (kilit + çalıştırma + üretilen fişler) tek atomik batch'te yazmayı sağlar.
 *
 * ## Kiracı sınırı
 *
 * Kiracıya ait her tabloda `site_id` vardır ve NOT NULL'dur. İstisna yoktur;
 * platforma ait satırlar `PLATFORM_SCOPE` sabitini ("_platform") taşır. NULL
 * kullanılmamasının sebebi: SQLite'ta NULL'lar benzersizlik kontrolünde ayrı
 * sayılır, bu da "tek bir global TÜFE" gibi kısıtları sessizce delerdi.
 *
 * Bir kiracının sorgusu `site_id = ?` (paylaşılan referans veride
 * `site_id IN (?, '_platform')`) ile daraltılır. Bu daraltmayı elle yazma —
 * kiracı sarmalayıcısından geç.
 */

const now = sql`CURRENT_TIMESTAMP`;

/** Platforma (bize) ait satırların kiracı kimliği. */
export const PLATFORM_SCOPE = "_platform";

/* ------------------------------------------------------------------ *
 * Kiracı ve kimlik
 * ------------------------------------------------------------------ */

/** Bir müşteri: site, apartman veya yönetim şirketi. */
export const tenants = sqliteTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** URL'de ve yönetimde kullanılan kısa anahtar */
    slug: text("slug").notNull(),
    /** trial | active | suspended | cancelled */
    status: text("status").notNull().default("trial"),
    plan: text("plan").notNull().default("starter"),
    contactName: text("contact_name").notNull().default(""),
    contactEmail: text("contact_email").notNull().default(""),
    contactPhone: text("contact_phone").notNull().default(""),
    city: text("city").notNull().default(""),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("tenants_slug_unique").on(table.slug),
    index("tenants_status_idx").on(table.status),
  ],
);

/**
 * Oturum açan kişi.
 *
 * `siteId` = PLATFORM_SCOPE ise platform yöneticisidir (biz) ve `/admin`
 * görür; aksi halde yalnız kendi kiracısının Site360 panelini görür.
 * Parola Workers'ta bcrypt bulunmadığı için WebCrypto PBKDF2-SHA256 ile
 * saklanır; iterasyon sayısı satıra yazılır ki ileride artırmak eski
 * kayıtları geçersiz kılmasın.
 */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull().default(""),
    /** platform_admin | tenant_admin | tenant_user */
    role: text("role").notNull().default("tenant_user"),
    passwordHash: text("password_hash").notNull().default(""),
    passwordSalt: text("password_salt").notNull().default(""),
    passwordIterations: integer("password_iterations").notNull().default(210000),
    /** active | disabled */
    status: text("status").notNull().default("active"),
    lastLoginAt: text("last_login_at"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    index("users_site_idx").on(table.siteId),
  ],
);

/**
 * Açık oturum.
 *
 * `id` çerezdeki jetonun kendisi değil, SHA-256 özetidir. Veritabanı sızsa
 * bile özetten jeton üretilemez, dolayısıyla oturum çalınamaz.
 */
export const sessions = sqliteTable(
  "sessions",
  {
    /** Çerezdeki jetonun SHA-256 özeti (hex) */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** users.site_id kopyası — her istekte JOIN atmamak için */
    siteId: text("site_id").notNull(),
    role: text("role").notNull(),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull().default(now),
  },
  (table) => [
    index("sessions_user_idx").on(table.userId),
    index("sessions_expires_idx").on(table.expiresAt),
  ],
);

/* ------------------------------------------------------------------ *
 * Kiracı verisi — tahakkuk motoru
 * ------------------------------------------------------------------ */

/** Tahakkukun hedeflediği bağımsız bölümler. */
export const units = sqliteTable(
  "units",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull(),
    siteName: text("site_name").notNull().default("Esma Caddesi Sitesi"),
    block: text("block").notNull(),
    doorNo: text("door_no").notNull(),
    residentName: text("resident_name").notNull(),
    residentRole: text("resident_role").notNull().default("Malik"),
    duesGroup: text("dues_group").notNull().default("Standart"),
    shareRatio: real("share_ratio").notNull().default(1),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull().default(now),
  },
  (table) => [
    uniqueIndex("units_site_block_door_unique").on(table.siteId, table.block, table.doorNo),
  ],
);

/**
 * Artış endeksi tanımları — "sabitler". Oran kurala değil buraya yazılır.
 *
 * `site_id = PLATFORM_SCOPE` satırları tüm kiracılara açıktır (TÜFE gibi
 * yayımlanan endeksler tek yerden yönetilir); kiracının kendi sözleşmesine
 * bağlı sabit endeksi ise kendi `site_id` değeriyle yazılır.
 */
export const indexDefinitions = sqliteTable(
  "index_definitions",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull().default(PLATFORM_SCOPE),
    code: text("code").notNull(),
    name: text("name").notNull(),
    /** published: dışarıdan yayımlanan oran (TÜFE) · fixed: sözleşmeye bağlı sabit oran */
    kind: text("kind").notNull().default("published"),
    description: text("description").notNull().default(""),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [uniqueIndex("index_definitions_site_code_unique").on(table.siteId, table.code)],
);

/** Endeksin dönem dönem oranı. Bir satır değişince bağlı tüm kurallar etkilenir. */
export const indexRates = sqliteTable(
  "index_rates",
  {
    id: text("id").primaryKey(),
    /** index_definitions.site_id kopyası — kiracı daraltması JOIN olmadan yapılsın */
    siteId: text("site_id").notNull().default(PLATFORM_SCOPE),
    indexId: text("index_id")
      .notNull()
      .references(() => indexDefinitions.id, { onDelete: "cascade" }),
    /** YYYY-MM */
    period: text("period").notNull(),
    /** Yüzde değeri: 24.5 => %24,5 */
    rate: real("rate").notNull(),
    source: text("source").notNull().default(""),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [uniqueIndex("index_rates_index_period_unique").on(table.indexId, table.period)],
);

/** Otomatik işlem kuralı — periyodik tahakkuk tarifi. */
export const automationRules = sqliteTable(
  "automation_rules",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull(),
    name: text("name").notNull(),
    /** income | expense */
    direction: text("direction").notNull().default("income"),
    /** all-units | block | dues-group | unit | current-account */
    targetType: text("target_type").notNull().default("all-units"),
    targetRef: text("target_ref").notNull().default(""),
    /** Gelir türü veya gider türü adı */
    category: text("category").notNull().default("Aidat"),
    /** startPeriod dönemindeki birim tutar; endeks bunun üzerine uygulanır */
    baseAmount: real("base_amount").notNull().default(0),
    /** Gelirde mesken payı ile çarpılsın mı */
    useShareRatio: integer("use_share_ratio", { mode: "boolean" }).notNull().default(false),
    indexId: text("index_id").references(() => indexDefinitions.id, { onDelete: "set null" }),
    /** none | index | manual */
    rateMode: text("rate_mode").notNull().default("none"),
    manualRate: real("manual_rate").notNull().default(0),
    /** none | nearest-1 | nearest-10 | up-10 | up-100 */
    rounding: text("rounding").notNull().default("none"),
    /** monthly | quarterly | yearly */
    frequency: text("frequency").notNull().default("monthly"),
    dayOfMonth: integer("day_of_month").notNull().default(1),
    /** YYYY-MM */
    startPeriod: text("start_period").notNull(),
    /** YYYY-MM · null = süresiz */
    endPeriod: text("end_period"),
    descriptionTemplate: text("description_template").notNull().default("{donem} {kural}"),
    /** active | paused */
    status: text("status").notNull().default("active"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [
    index("automation_rules_status_idx").on(table.status),
    index("automation_rules_site_idx").on(table.siteId),
  ],
);

/**
 * Dönem kilidi — idempotency'nin tek kaynağı.
 *
 * (rule_id, period) benzersizdir. Bir dönem için tahakkuk yazılmadan önce
 * kilit satırı aynı batch içinde eklenir; ikinci deneme UNIQUE ihlaliyle
 * düşer, böylece eşzamanlı iki tetikleyici mükerrer fiş üretemez.
 * Geri alma kilidi siler ve dönem yeniden çalıştırılabilir hale gelir.
 *
 * `site_id` benzersizliğe EKLENMEZ: `rule_id` zaten tek bir kiracıya ait
 * global benzersiz bir UUID'dir, dolayısıyla kiracı bilgisi kısıtta zaten
 * örtüktür. Kolon yalnızca kiracı bazlı okuma ve silme için vardır.
 */
export const automationPeriodLocks = sqliteTable(
  "automation_period_locks",
  {
    ruleId: text("rule_id").notNull(),
    siteId: text("site_id").notNull(),
    period: text("period").notNull(),
    runId: text("run_id").notNull(),
    createdAt: text("created_at").notNull().default(now),
  },
  (table) => [uniqueIndex("automation_period_locks_unique").on(table.ruleId, table.period)],
);

/** Çalıştırma geçmişi. */
export const automationRuns = sqliteTable(
  "automation_runs",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull(),
    ruleId: text("rule_id").notNull(),
    ruleName: text("rule_name").notNull().default(""),
    /** YYYY-MM */
    period: text("period").notNull(),
    /** schedule | catchup | manual | external | preview */
    trigger: text("trigger").notNull().default("schedule"),
    /** success | failed | reversed */
    status: text("status").notNull().default("success"),
    entryCount: integer("entry_count").notNull().default(0),
    totalAmount: real("total_amount").notNull().default(0),
    unitAmount: real("unit_amount").notNull().default(0),
    /** Baz tutara göre uygulanan birikimli artış yüzdesi */
    appliedRate: real("applied_rate").notNull().default(0),
    error: text("error").notNull().default(""),
    startedAt: text("started_at").notNull().default(now),
    finishedAt: text("finished_at").notNull().default(now),
    reversedAt: text("reversed_at"),
    reversedReason: text("reversed_reason").notNull().default(""),
  },
  (table) => [
    index("automation_runs_rule_idx").on(table.ruleId),
    index("automation_runs_period_idx").on(table.period),
    index("automation_runs_site_idx").on(table.siteId),
  ],
);

/** Motorun ürettiği finansal kayıtlar. Finans ekranları buradan okur. */
export const ledgerEntries = sqliteTable(
  "ledger_entries",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id").notNull(),
    runId: text("run_id"),
    ruleId: text("rule_id"),
    unitId: text("unit_id"),
    /** Gider tarafında cari/tedarikçi adı */
    counterparty: text("counterparty").notNull().default(""),
    /** income | expense */
    direction: text("direction").notNull(),
    category: text("category").notNull(),
    /** YYYY-MM */
    period: text("period").notNull(),
    amount: real("amount").notNull(),
    paidAmount: real("paid_amount").notNull().default(0),
    /** YYYY-MM-DD */
    dueDate: text("due_date").notNull(),
    description: text("description").notNull().default(""),
    /** open | paid | reversed */
    status: text("status").notNull().default("open"),
    /** automation | manual | seed */
    source: text("source").notNull().default("automation"),
    createdAt: text("created_at").notNull().default(now),
  },
  (table) => [
    index("ledger_entries_period_idx").on(table.period),
    index("ledger_entries_unit_idx").on(table.unitId),
    index("ledger_entries_run_idx").on(table.runId),
    index("ledger_entries_status_idx").on(table.status),
    index("ledger_entries_site_idx").on(table.siteId),
  ],
);

/**
 * Anahtar-değer sistem durumu: son telafi kontrolü, seed sürümü.
 *
 * Anahtar artık kiracı başınadır; benzersizlik (site_id, key) çiftindedir.
 * Aksi halde bir kiracının telafi zaman damgası diğerininkini ezerdi.
 */
export const systemState = sqliteTable(
  "system_state",
  {
    siteId: text("site_id").notNull().default(PLATFORM_SCOPE),
    key: text("key").notNull(),
    value: text("value").notNull().default(""),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (table) => [uniqueIndex("system_state_site_key_unique").on(table.siteId, table.key)],
);

export type Tenant = typeof tenants.$inferSelect;
export type User = typeof users.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type Unit = typeof units.$inferSelect;
export type IndexDefinition = typeof indexDefinitions.$inferSelect;
export type IndexRate = typeof indexRates.$inferSelect;
export type AutomationRule = typeof automationRules.$inferSelect;
export type AutomationRun = typeof automationRuns.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;

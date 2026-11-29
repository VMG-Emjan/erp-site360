/**
 * Tahakkuk motorunun D1 tarafı: okuma, atomik çalıştırma, geri alma, telafi.
 *
 * Saf hesaplama `engine.ts` içindedir. Buradaki işin tamamı kalıcılık ve
 * atomiklik: bir dönemin fişleri ya tamamen yazılır ya da hiç yazılmaz.
 *
 * ## Kiracı kuralı
 *
 * Bu dosyadaki her dışa açık fonksiyon ilk argümandan sonra bir `siteId`
 * alır ve her sorgu `owned()` / `shared()` ile daraltılır. Daraltmasız tek
 * bir sorgu, bir sitenin finansal verisini başka bir siteye sızdırır.
 * `tests/tenant-isolation.test.mjs` bu dosyayı tarayıp daraltmasız sorgu
 * kalmadığını doğrular.
 */

import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";

import { getDb } from "@/db";
import {
  automationPeriodLocks,
  automationRules,
  automationRuns,
  indexDefinitions,
  indexRates,
  ledgerEntries,
  systemState,
  tenants,
  units,
} from "@/db/schema";
import type { AutomationRule, IndexDefinition, IndexRate, LedgerEntry, Unit } from "@/db/schema";
import {
  duePeriods,
  planRun,
  type Direction,
  type Frequency,
  type RateInput,
  type RateMode,
  type Rounding,
  type RunPlan,
  type RuleInput,
  type TargetType,
  type UnitInput,
} from "./engine.ts";
import { addPeriods, comparePeriods } from "../period.ts";
import { chunkForD1 } from "../d1.ts";
import { owned, PLATFORM_SCOPE, requireSiteId, shared, type SiteId } from "../tenant/scope.ts";

export type Db = Awaited<ReturnType<typeof getDb>>;

type BatchStatement = Parameters<Db["batch"]>[0][number];

/** Drizzle'ın batch imzası boş olmayan demet ister; tek yerde daraltıyoruz. */
async function runBatch(db: Db, statements: BatchStatement[]) {
  if (statements.length === 0) return;
  await db.batch(statements as [BatchStatement, ...BatchStatement[]]);
}


/** Telafi taramasının en sık çalışabileceği aralık (ms). */
export const CATCH_UP_THROTTLE_MS = 5 * 60 * 1000;

export const SEED_VERSION = "2026-09-05.1";
const SEED_KEY = "seed_version";
const LAST_CATCH_UP_KEY = "last_catchup_at";

/** Yayımlanan TÜFE tüm kiracılarda ortaktır; kodu tek yerde tutulur. */
export const SHARED_INDEX_CODE = "TUFE";

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Drizzle satırını motorun beklediği saf girdiye çevirir. */
export function toRuleInput(row: AutomationRule): RuleInput {
  return {
    id: row.id,
    name: row.name,
    direction: row.direction as Direction,
    targetType: row.targetType as TargetType,
    targetRef: row.targetRef,
    category: row.category,
    baseAmount: row.baseAmount,
    useShareRatio: row.useShareRatio,
    indexId: row.indexId,
    rateMode: row.rateMode as RateMode,
    manualRate: row.manualRate,
    rounding: row.rounding as Rounding,
    frequency: row.frequency as Frequency,
    dayOfMonth: row.dayOfMonth,
    startPeriod: row.startPeriod,
    endPeriod: row.endPeriod,
    descriptionTemplate: row.descriptionTemplate,
    status: row.status,
  };
}

export function toUnitInput(row: Unit): UnitInput {
  return {
    id: row.id,
    block: row.block,
    doorNo: row.doorNo,
    residentName: row.residentName,
    duesGroup: row.duesGroup,
    shareRatio: row.shareRatio,
    active: row.active,
  };
}

// ---------------------------------------------------------------- okuma ----

export async function listUnits(db: Db, siteId: SiteId): Promise<Unit[]> {
  return db
    .select()
    .from(units)
    .where(owned(units.siteId, requireSiteId(siteId)))
    .orderBy(asc(units.block), asc(units.doorNo));
}

/** Kiracının kendi endeksleri + platformun yayımladıkları. */
export async function listIndexDefinitions(db: Db, siteId: SiteId): Promise<IndexDefinition[]> {
  return db
    .select()
    .from(indexDefinitions)
    .where(shared(indexDefinitions.siteId, requireSiteId(siteId)))
    .orderBy(asc(indexDefinitions.code));
}

export async function listIndexRates(db: Db, siteId: SiteId): Promise<IndexRate[]> {
  return db
    .select()
    .from(indexRates)
    .where(shared(indexRates.siteId, requireSiteId(siteId)))
    .orderBy(desc(indexRates.period));
}

export async function listRules(db: Db, siteId: SiteId): Promise<AutomationRule[]> {
  return db
    .select()
    .from(automationRules)
    .where(owned(automationRules.siteId, requireSiteId(siteId)))
    .orderBy(asc(automationRules.name));
}

export async function listRuns(db: Db, siteId: SiteId, limit = 60) {
  return db
    .select()
    .from(automationRuns)
    .where(owned(automationRuns.siteId, requireSiteId(siteId)))
    .orderBy(desc(automationRuns.startedAt), desc(automationRuns.period))
    .limit(limit);
}

export async function listEntries(db: Db, siteId: SiteId, limit = 500): Promise<LedgerEntry[]> {
  return db
    .select()
    .from(ledgerEntries)
    .where(and(owned(ledgerEntries.siteId, requireSiteId(siteId)), ne(ledgerEntries.status, "reversed")))
    .orderBy(desc(ledgerEntries.period), desc(ledgerEntries.createdAt))
    .limit(limit);
}

export async function listEntriesForRun(db: Db, siteId: SiteId, runId: string): Promise<LedgerEntry[]> {
  return db
    .select()
    .from(ledgerEntries)
    .where(and(owned(ledgerEntries.siteId, requireSiteId(siteId)), eq(ledgerEntries.runId, runId)));
}

/** Bir kuralın halihazırda tamamlanmış dönemleri — idempotency kaynağı. */
export async function completedPeriods(db: Db, siteId: SiteId, ruleId: string): Promise<string[]> {
  const rows = await db
    .select({ period: automationPeriodLocks.period })
    .from(automationPeriodLocks)
    .where(
      and(owned(automationPeriodLocks.siteId, requireSiteId(siteId)), eq(automationPeriodLocks.ruleId, ruleId)),
    );
  return rows.map((row) => row.period);
}

async function allLocks(db: Db, siteId: SiteId): Promise<Map<string, Set<string>>> {
  const rows = await db
    .select()
    .from(automationPeriodLocks)
    .where(owned(automationPeriodLocks.siteId, requireSiteId(siteId)));
  const map = new Map<string, Set<string>>();
  for (const row of rows) {
    const bucket = map.get(row.ruleId) ?? new Set<string>();
    bucket.add(row.period);
    map.set(row.ruleId, bucket);
  }
  return map;
}

// ------------------------------------------------------------ çalıştırma ----

export type RunOutcome = {
  runId: string | null;
  ruleId: string;
  ruleName: string;
  period: string;
  status: "success" | "skipped" | "failed";
  entryCount: number;
  totalAmount: number;
  appliedRate: number;
  unitAmount: number;
  message: string;
};

/**
 * Tek dönemi atomik yazar.
 *
 * Kilit satırı fişlerle AYNI batch içindedir: (rule_id, period) UNIQUE olduğu
 * için ikinci bir eşzamanlı çağrı batch'in tamamıyla birlikte düşer ve
 * mükerrer fiş oluşmaz. Bu yüzden "önce kontrol et sonra yaz" yarışı yoktur.
 * `rule_id` global benzersiz olduğundan kısıt kiracılar arasında da geçerlidir.
 */
export async function executeRun(
  db: Db,
  siteId: SiteId,
  plan: RunPlan,
  trigger: string,
): Promise<RunOutcome> {
  const site = requireSiteId(siteId);
  const runId = newId("run");
  const timestamp = nowIso();

  const statements = [
    db.insert(automationPeriodLocks).values({
      ruleId: plan.ruleId,
      siteId: site,
      period: plan.period,
      runId,
      createdAt: timestamp,
    }),
    db.insert(automationRuns).values({
      id: runId,
      siteId: site,
      ruleId: plan.ruleId,
      ruleName: plan.ruleName,
      period: plan.period,
      trigger,
      status: "success",
      entryCount: plan.entries.length,
      totalAmount: plan.totalAmount,
      unitAmount: plan.unitAmount,
      appliedRate: plan.appliedRate,
      startedAt: timestamp,
      finishedAt: timestamp,
    }),
    ...plan.entries.map((entry) =>
      db.insert(ledgerEntries).values({
        id: newId("led"),
        siteId: site,
        runId,
        ruleId: plan.ruleId,
        unitId: entry.unitId,
        counterparty: entry.counterparty,
        direction: entry.direction,
        category: entry.category,
        period: entry.period,
        amount: entry.amount,
        dueDate: entry.dueDate,
        description: entry.description,
        status: "open",
        source: "automation",
        createdAt: timestamp,
      }),
    ),
  ];

  try {
    await runBatch(db, statements);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/UNIQUE constraint failed: automation_period_locks/i.test(message)) {
      return {
        runId: null,
        ruleId: plan.ruleId,
        ruleName: plan.ruleName,
        period: plan.period,
        status: "skipped",
        entryCount: 0,
        totalAmount: 0,
        appliedRate: plan.appliedRate,
        unitAmount: plan.unitAmount,
        message: "Bu dönem zaten tahakkuk etmiş, atlandı.",
      };
    }

    // Başarısız çalıştırma da geçmişte görünmeli; kilit yazılmadığı için
    // dönem yeniden denenebilir kalır.
    await db.insert(automationRuns).values({
      id: runId,
      siteId: site,
      ruleId: plan.ruleId,
      ruleName: plan.ruleName,
      period: plan.period,
      trigger,
      status: "failed",
      entryCount: 0,
      totalAmount: 0,
      unitAmount: plan.unitAmount,
      appliedRate: plan.appliedRate,
      error: message.slice(0, 400),
      startedAt: timestamp,
      finishedAt: nowIso(),
    });

    return {
      runId,
      ruleId: plan.ruleId,
      ruleName: plan.ruleName,
      period: plan.period,
      status: "failed",
      entryCount: 0,
      totalAmount: 0,
      appliedRate: plan.appliedRate,
      unitAmount: plan.unitAmount,
      message,
    };
  }

  return {
    runId,
    ruleId: plan.ruleId,
    ruleName: plan.ruleName,
    period: plan.period,
    status: "success",
    entryCount: plan.entries.length,
    totalAmount: plan.totalAmount,
    appliedRate: plan.appliedRate,
    unitAmount: plan.unitAmount,
    message: `${plan.entries.length} kayıt oluşturuldu.`,
  };
}

/** Bir kuralın bekleyen tüm dönemlerini sırayla işler. */
export async function runRuleCatchUp(
  db: Db,
  rule: AutomationRule,
  context: { units: UnitInput[]; rates: RateInput[]; indexes: IndexDefinition[] },
  now: Date,
  trigger: string,
  completed: Iterable<string>,
): Promise<RunOutcome[]> {
  const ruleInput = toRuleInput(rule);
  const expectMonthlyRates =
    ruleInput.rateMode === "index" &&
    context.indexes.find((entry) => entry.id === ruleInput.indexId)?.kind === "published";

  const pending = duePeriods(ruleInput, now, completed);
  const outcomes: RunOutcome[] = [];

  for (const period of pending) {
    const plan = planRun(ruleInput, context.units, context.rates, period, { expectMonthlyRates });
    // Kiracı kuralın kendi satırından gelir; çağıranın verdiği değere güvenilmez.
    outcomes.push(await executeRun(db, rule.siteId, plan, trigger));
  }

  return outcomes;
}

/** Tek kiracının tüm aktif kuralları için telafi taraması. */
export async function runAllDue(
  db: Db,
  siteId: SiteId,
  now: Date,
  trigger: string,
): Promise<RunOutcome[]> {
  const site = requireSiteId(siteId);
  const [unitRows, rateRows, indexRows, ruleRows, locks] = await Promise.all([
    listUnits(db, site),
    listIndexRates(db, site),
    listIndexDefinitions(db, site),
    listRules(db, site),
    allLocks(db, site),
  ]);

  const context = {
    units: unitRows.map(toUnitInput),
    rates: rateRows.map((row) => ({ indexId: row.indexId, period: row.period, rate: row.rate })),
    indexes: indexRows,
  };

  const outcomes: RunOutcome[] = [];
  for (const rule of ruleRows) {
    if (rule.status !== "active") continue;
    outcomes.push(
      ...(await runRuleCatchUp(db, rule, context, now, trigger, locks.get(rule.id) ?? [])),
    );
  }

  await writeSystemState(db, site, LAST_CATCH_UP_KEY, now.toISOString());

  return outcomes;
}

/** Aktif tüm kiracılar için telafi — dış tetikleyicinin (cron yerine) girişi. */
export async function runAllTenantsDue(
  db: Db,
  now: Date,
  trigger: string,
): Promise<Array<{ siteId: string; tenantName: string; outcomes: RunOutcome[] }>> {
  const rows = await db
    .select({ id: tenants.id, name: tenants.name })
    .from(tenants)
    .where(eq(tenants.status, "active"))
    .orderBy(asc(tenants.name));

  const results: Array<{ siteId: string; tenantName: string; outcomes: RunOutcome[] }> = [];
  for (const tenant of rows) {
    results.push({
      siteId: tenant.id,
      tenantName: tenant.name,
      outcomes: await runAllDue(db, tenant.id, now, trigger),
    });
  }
  return results;
}

/** Önizleme: hiçbir şey yazmadan bekleyen dönemlerin planını döndürür. */
export async function previewRule(
  db: Db,
  siteId: SiteId,
  ruleInput: RuleInput,
  now: Date,
  options: { periods?: string[] } = {},
): Promise<RunPlan[]> {
  const site = requireSiteId(siteId);
  const [unitRows, rateRows, indexRows] = await Promise.all([
    listUnits(db, site),
    listIndexRates(db, site),
    listIndexDefinitions(db, site),
  ]);

  const unitInputs = unitRows.map(toUnitInput);
  const rates = rateRows.map((row) => ({ indexId: row.indexId, period: row.period, rate: row.rate }));
  const expectMonthlyRates =
    ruleInput.rateMode === "index" &&
    indexRows.find((entry) => entry.id === ruleInput.indexId)?.kind === "published";

  const completed = ruleInput.id ? await completedPeriods(db, site, ruleInput.id) : [];
  const periods =
    options.periods && options.periods.length > 0
      ? options.periods
      : duePeriods({ ...ruleInput, status: "active" }, now, completed);

  return periods.map((period) => planRun(ruleInput, unitInputs, rates, period, { expectMonthlyRates }));
}

// -------------------------------------------------------------- geri alma ----

/**
 * Çalıştırmayı geri alır: fişler `reversed` işaretlenir, dönem kilidi silinir.
 *
 * Fişler silinmez çünkü denetim izi kalmalı; finans ekranları `reversed`
 * kayıtları zaten dışarıda bırakır. Kilit silindiği için dönem yeniden
 * çalıştırılabilir hale gelir.
 */
export async function reverseRun(db: Db, siteId: SiteId, runId: string, reason: string) {
  const site = requireSiteId(siteId);
  const [run] = await db
    .select()
    .from(automationRuns)
    .where(and(owned(automationRuns.siteId, site), eq(automationRuns.id, runId)))
    .limit(1);
  if (!run) return { ok: false as const, error: "Çalıştırma bulunamadı." };
  if (run.status === "reversed") return { ok: false as const, error: "Bu çalıştırma zaten geri alınmış." };

  const timestamp = nowIso();

  await runBatch(db, [
    db
      .update(ledgerEntries)
      .set({ status: "reversed" })
      .where(and(owned(ledgerEntries.siteId, site), eq(ledgerEntries.runId, runId))),
    db
      .delete(automationPeriodLocks)
      .where(
        and(
          owned(automationPeriodLocks.siteId, site),
          eq(automationPeriodLocks.ruleId, run.ruleId),
          eq(automationPeriodLocks.period, run.period),
        ),
      ),
    db
      .update(automationRuns)
      .set({ status: "reversed", reversedAt: timestamp, reversedReason: reason.slice(0, 200) })
      .where(and(owned(automationRuns.siteId, site), eq(automationRuns.id, runId))),
  ]);

  return { ok: true as const, run };
}

// ------------------------------------------------------------------ telafi ----

/**
 * İstek başına telafi kontrolü.
 *
 * Zamanlanmış cron bu barındırma katmanında tanımlanamadığı için tahakkuk,
 * tahakkuk anı geçtikten sonraki ilk sunucu isteğinde kapanır. D1'i her
 * istekte yormamak için `CATCH_UP_THROTTLE_MS` boyunca tekrar taranmaz.
 * Kısıtlama anahtarı kiracı başınadır; bir sitenin taraması diğerininkini
 * bastırmaz.
 *
 * `force` yalnız kuralların YENİ oluştuğu anda kullanılır (seed). Kısıtlama
 * zaman damgası kurallardan önce yazılmış olabilir; o durumda yeni kiracı
 * kuralları hazır olduğu hâlde kısıtlama süresi dolana kadar bomboş görünür.
 */
export async function ensureCatchUp(
  db: Db,
  siteId: SiteId,
  now: Date = new Date(),
  options: { force?: boolean } = {},
) {
  const site = requireSiteId(siteId);
  const value = options.force ? null : await readSystemState(db, site, LAST_CATCH_UP_KEY);

  if (value) {
    const last = new Date(value).getTime();
    if (Number.isFinite(last) && now.getTime() - last < CATCH_UP_THROTTLE_MS) {
      return { skipped: true as const, outcomes: [] as RunOutcome[] };
    }
  }

  const outcomes = await runAllDue(db, site, now, "catchup");
  return { skipped: false as const, outcomes };
}

export async function readSystemState(db: Db, siteId: SiteId, key: string): Promise<string | null> {
  const [row] = await db
    .select()
    .from(systemState)
    .where(and(owned(systemState.siteId, requireSiteId(siteId)), eq(systemState.key, key)))
    .limit(1);
  return row?.value ?? null;
}

export async function writeSystemState(db: Db, siteId: SiteId, key: string, value: string) {
  const site = requireSiteId(siteId);
  await db
    .insert(systemState)
    .values({ siteId: site, key, value, updatedAt: nowIso() })
    .onConflictDoUpdate({
      target: [systemState.siteId, systemState.key],
      set: { value, updatedAt: nowIso() },
    });
}

// -------------------------------------------------------------------- seed ----

const SEED_UNITS: Array<[string, string, string, string, string, number]> = [
  ["A Blok", "1", "Şahnur Akışık", "Malik", "Standart", 1],
  ["A Blok", "2", "Burcu Önür", "Malik", "Standart", 1],
  ["A Blok", "3", "Çınar Körmükçü", "Kiracı", "Standart", 1],
  ["A Blok", "4", "Esma Erbulak", "Malik", "Standart", 1.2],
  ["A Blok", "5", "Şahnur Paksüt", "Malik", "Standart", 1],
  ["B Blok", "1", "Alp Aybar", "Kiracı", "Standart", 1],
  ["B Blok", "2", "Cem Tütüncü", "Malik", "Standart", 1],
  ["B Blok", "7", "Meriç Egeli", "Malik", "Dükkan", 2],
  ["C Blok", "3", "Ece Kocabıyık", "Kiracı", "Standart", 1],
  ["C Blok", "10", "Atakan Ozansoy", "Malik", "Standart", 1.1],
];

const SEED_RATES: Array<[string, number, string]> = [
  ["2026-02", 4.5, "TÜİK aylık"],
  ["2026-03", 3.2, "TÜİK aylık"],
  ["2026-04", 2.8, "TÜİK aylık"],
  ["2026-05", 2.1, "TÜİK aylık"],
  ["2026-06", 1.9, "TÜİK aylık"],
  ["2026-07", 2.4, "TÜİK aylık"],
  ["2026-08", 2.2, "TÜİK aylık"],
];

/**
 * Yayımlanan endeksi platform kapsamında bir kez kurar.
 *
 * TÜFE her kiracıda aynıdır; kiracı başına kopyalansaydı bir oran düzeltmesi
 * için N kiracıyı tek tek güncellemek gerekirdi. Platform satırı tüm
 * kiracılara `shared()` üzerinden görünür.
 */
export async function ensurePlatformIndexes(db: Db): Promise<string> {
  const [existing] = await db
    .select()
    .from(indexDefinitions)
    .where(and(owned(indexDefinitions.siteId, PLATFORM_SCOPE), eq(indexDefinitions.code, SHARED_INDEX_CODE)))
    .limit(1);

  if (existing) return existing.id;

  const timestamp = nowIso();
  const tufeId = newId("idx");

  await runBatch(db, [
    db.insert(indexDefinitions).values({
      id: tufeId,
      siteId: PLATFORM_SCOPE,
      code: SHARED_INDEX_CODE,
      name: "TÜFE (Tüketici Fiyat Endeksi)",
      kind: "published",
      description: "TÜİK tarafından aylık yayımlanan tüketici fiyat endeksi oranı.",
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
    // 9 kolon: parçalanmazsa 7 satır bile tavanın altında kalır, yine de
    // oran listesi büyüdüğünde sessizce patlamasın diye aynı kapıdan geçer.
    ...chunkForD1(
      SEED_RATES.map(([period, rate, source]) => ({
        id: newId("rate"),
        siteId: PLATFORM_SCOPE,
        indexId: tufeId,
        period,
        rate,
        source,
        createdAt: timestamp,
        updatedAt: timestamp,
      })),
      9,
    ).map((rows) => db.insert(indexRates).values(rows)),
  ]);

  return tufeId;
}

/**
 * Bir kiracıyı gösterime hazır hale getirir. Sürüm anahtarıyla korunur,
 * ikinci çağrı hiçbir şey yazmaz.
 */
export async function ensureSeed(db: Db, siteId: SiteId) {
  const site = requireSiteId(siteId);
  const current = await readSystemState(db, site, SEED_KEY);
  if (current === SEED_VERSION) return { seeded: false as const };

  const existing = await db
    .select({ id: units.id })
    .from(units)
    .where(owned(units.siteId, site))
    .limit(1);
  if (existing.length > 0) {
    await writeSystemState(db, site, SEED_KEY, SEED_VERSION);
    return { seeded: false as const };
  }

  const tufeId = await ensurePlatformIndexes(db);
  const timestamp = nowIso();
  const fixedId = newId("idx");

  await runBatch(db, [
    db.insert(indexDefinitions).values({
      id: fixedId,
      siteId: site,
      code: "SABIT-10",
      name: "Sabit %10 artış",
      kind: "fixed",
      description: "Sözleşmeye bağlı, yılda bir uygulanan sabit artış oranı.",
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
    db.insert(indexRates).values({
      id: newId("rate"),
      siteId: site,
      indexId: fixedId,
      // Başlangıç dönemine yazılan oran uygulanmaz (baz tutar zaten o dönemin
      // tutarıdır); sabit artış yıl ortasında devreye girer.
      period: "2026-07",
      rate: 10,
      source: "Yönetim kurulu kararı",
      note: "Yılda bir uygulanır.",
      createdAt: timestamp,
      updatedAt: timestamp,
    }),
    // 10 kolon × 10 satır = 100 bağlı parametre, yani tam tavan. `site_id`
    // eklendiğinde bu insert tek başına "too many SQL variables" veriyordu.
    ...chunkForD1(
      SEED_UNITS.map(([block, doorNo, residentName, residentRole, duesGroup, shareRatio]) => ({
        id: newId("unit"),
        siteId: site,
        block,
        doorNo,
        residentName,
        residentRole,
        duesGroup,
        shareRatio,
        createdAt: timestamp,
      })),
      10,
    ).map((rows) => db.insert(units).values(rows)),
    // 23 kolon: bir ifadede en fazla 4 kural sığar, bu yüzden 3 kural tek
    // ifadede kalıyor ama liste büyürse otomatik bölünür.
    ...chunkForD1([
      {
        id: newId("rule"),
        siteId: site,
        name: "Aylık aidat",
        direction: "income",
        targetType: "all-units",
        targetRef: "",
        category: "Aidat",
        baseAmount: 3500,
        useShareRatio: false,
        indexId: tufeId,
        rateMode: "index",
        manualRate: 0,
        rounding: "nearest-10",
        frequency: "monthly",
        dayOfMonth: 1,
        startPeriod: "2026-01",
        descriptionTemplate: "{donem} aidatı · {blok} {kapi}",
        status: "active",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      {
        id: newId("rule"),
        siteId: site,
        name: "Demirbaş fonu",
        direction: "income",
        targetType: "all-units",
        targetRef: "",
        category: "Demirbaş fonu",
        baseAmount: 1000,
        useShareRatio: true,
        indexId: fixedId,
        rateMode: "index",
        manualRate: 0,
        rounding: "up-10",
        frequency: "quarterly",
        dayOfMonth: 1,
        startPeriod: "2026-01",
        descriptionTemplate: "{donem} demirbaş fonu · {blok} {kapi}",
        status: "active",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      {
        id: newId("rule"),
        siteId: site,
        name: "Asansör bakımı",
        direction: "expense",
        targetType: "current-account",
        targetRef: "ABC Asansör Ltd.",
        category: "Bakım",
        baseAmount: 7250,
        useShareRatio: false,
        indexId: null,
        rateMode: "none",
        manualRate: 0,
        rounding: "none",
        frequency: "monthly",
        dayOfMonth: 15,
        startPeriod: "2026-01",
        descriptionTemplate: "{donem} asansör bakım bedeli",
        status: "active",
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ], 23).map((rows) => db.insert(automationRules).values(rows)),
    db.insert(systemState).values({ siteId: site, key: SEED_KEY, value: SEED_VERSION, updatedAt: timestamp }),
  ]);

  return { seeded: true as const };
}

const DEMO_COLLECTION_KEY = "demo_collections";

/**
 * Gösterim tahsilatı.
 *
 * Motor yalnız tahakkuk üretir; ödeme kaydı üretmez. Tahsilat hiç olmazsa
 * finans ekranları %0 tahsilat gösterir ve "bağlandı" iddiası boş görünür.
 * Bu adım, geçmiş dönemlerin fişlerini deterministik bir kuralla ödenmiş
 * işaretler: son iki dönem açık kalır, kalanlarda sabit bir borçlu kümesi
 * (C Blok ve 2/4 numaralı kapılar) ödememiş sayılır. Bir kez çalışır.
 */
export async function ensureDemoCollections(db: Db, siteId: SiteId, currentPeriod: string) {
  const site = requireSiteId(siteId);
  if ((await readSystemState(db, site, DEMO_COLLECTION_KEY)) === SEED_VERSION) return { applied: 0 };

  const [openRows, unitRows] = await Promise.all([
    db
      .select()
      .from(ledgerEntries)
      .where(and(owned(ledgerEntries.siteId, site), eq(ledgerEntries.status, "open"))),
    listUnits(db, site),
  ]);

  if (openRows.length === 0) return { applied: 0 };

  const debtorIds = new Set(
    unitRows.filter((unit) => unit.block === "C Blok" || ["2", "4"].includes(unit.doorNo)).map((unit) => unit.id),
  );
  const cutoff = addPeriods(currentPeriod, -2);

  const payable = openRows.filter((row) => {
    if (comparePeriods(row.period, cutoff) > 0) return false;
    if (row.unitId && debtorIds.has(row.unitId)) return false;
    return true;
  });

  await markEntriesPaid(db, site, payable.map((row) => row.id));
  await writeSystemState(db, site, DEMO_COLLECTION_KEY, SEED_VERSION);

  return { applied: payable.length };
}

/** Sıfırlama: bu kiracıda motorun ürettiği her şeyi siler, tanımları korur. */
export async function resetGeneratedData(db: Db, siteId: SiteId) {
  const site = requireSiteId(siteId);
  await runBatch(db, [
    db
      .delete(ledgerEntries)
      .where(and(owned(ledgerEntries.siteId, site), eq(ledgerEntries.source, "automation"))),
    db.delete(automationPeriodLocks).where(owned(automationPeriodLocks.siteId, site)),
    db.delete(automationRuns).where(owned(automationRuns.siteId, site)),
    db.delete(systemState).where(and(owned(systemState.siteId, site), eq(systemState.key, LAST_CATCH_UP_KEY))),
    db.delete(systemState).where(and(owned(systemState.siteId, site), eq(systemState.key, DEMO_COLLECTION_KEY))),
  ]);
}

/** Tahsilat simülasyonu: açık fişi ödenmiş yapar (finans ekranları için). */
export async function markEntriesPaid(db: Db, siteId: SiteId, entryIds: string[]) {
  if (entryIds.length === 0) return 0;
  const site = requireSiteId(siteId);

  // `IN (...)` listesi de bağlı parametre harcar: 200 kimlik tek sorguda
  // D1'in tavanını aşar ve tahsilat sessizce düşerdi.
  const rows: LedgerEntry[] = [];
  for (const idChunk of chunkForD1(entryIds, 1)) {
    rows.push(
      ...(await db
        .select()
        .from(ledgerEntries)
        .where(
          and(
            owned(ledgerEntries.siteId, site),
            inArray(ledgerEntries.id, idChunk),
            eq(ledgerEntries.status, "open"),
          ),
        )),
    );
  }

  if (rows.length === 0) return 0;

  await runBatch(
    db,
    rows.map((row) =>
      db
        .update(ledgerEntries)
        .set({ status: "paid", paidAmount: row.amount })
        .where(and(owned(ledgerEntries.siteId, site), eq(ledgerEntries.id, row.id))),
    ),
  );

  return rows.length;
}

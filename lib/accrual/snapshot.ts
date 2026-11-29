/**
 * Sunucudan istemciye giden tek veri paketi.
 *
 * Hem ilk sunucu render'ı (app/page.tsx) hem de istemcinin yenileme çağrısı
 * (/api/tahakkuk/ozet) aynı şekli kullanır; böylece ekranlar tek bir tipe
 * bakar ve "canlı veri" ile "demo veri" ayrımı tek yerden yönetilir.
 */

import { getDb } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { describeDbError } from "./http.ts";
import {
  applyRounding,
  cumulativeRate,
  duePeriods,
  roundMoney,
  type RuleInput,
} from "./engine.ts";
import {
  ensureCatchUp,
  ensureDemoCollections,
  ensureSeed,
  listEntries,
  listIndexDefinitions,
  listIndexRates,
  listRules,
  listRuns,
  listUnits,
  readSystemState,
  toRuleInput,
} from "./service.ts";
import { comparePeriods, periodOf } from "../period.ts";

export type UnitDto = {
  id: string;
  block: string;
  doorNo: string;
  residentName: string;
  residentRole: string;
  duesGroup: string;
  shareRatio: number;
  active: boolean;
};

export type RateDto = { id: string; period: string; rate: number; source: string; note: string };

export type IndexDto = {
  id: string;
  code: string;
  name: string;
  kind: string;
  description: string;
  active: boolean;
  rates: RateDto[];
  latestPeriod: string | null;
  latestRate: number | null;
  /** Bu endekse bağlı kural sayısı — "tek yerden güncellenir" etkisini gösterir. */
  linkedRuleCount: number;
};

export type RuleDto = RuleInput & {
  indexCode: string | null;
  createdAt: string;
  updatedAt: string;
  pendingPeriods: string[];
  completedCount: number;
  lastRunPeriod: string | null;
  lastRunAt: string | null;
  nextPeriod: string | null;
  currentAmount: number;
  currentRate: number;
};

export type RunDto = {
  id: string;
  ruleId: string;
  ruleName: string;
  period: string;
  trigger: string;
  status: string;
  entryCount: number;
  totalAmount: number;
  unitAmount: number;
  appliedRate: number;
  error: string;
  startedAt: string;
  finishedAt: string;
  reversedAt: string | null;
  reversedReason: string;
};

export type EntryDto = {
  id: string;
  runId: string | null;
  ruleId: string | null;
  unitId: string | null;
  unitLabel: string;
  residentName: string;
  counterparty: string;
  direction: string;
  category: string;
  period: string;
  amount: number;
  paidAmount: number;
  dueDate: string;
  description: string;
  status: string;
  source: string;
};

export type FinanceSummary = {
  currentPeriod: string;
  accruedIncome: number;
  accruedExpense: number;
  openReceivable: number;
  collected: number;
  unpaidExpense: number;
  overdueTotal: number;
  overdueCount: number;
  byPeriod: Array<{ period: string; income: number; expense: number; collected: number; open: number }>;
  byUnit: Array<{
    unitId: string;
    label: string;
    block: string;
    doorNo: string;
    residentName: string;
    accrued: number;
    paid: number;
    balance: number;
    overdue: number;
  }>;
  byIncomeCategory: Array<{ category: string; accrued: number; collected: number; open: number }>;
  byExpenseCategory: Array<{ category: string; accrued: number; paid: number; open: number }>;
  byCounterparty: Array<{ counterparty: string; accrued: number; paid: number; open: number }>;
};

export type AccrualSnapshot = {
  available: boolean;
  reason: string;
  generatedAt: string;
  currentPeriod: string;
  lastCatchUpAt: string | null;
  units: UnitDto[];
  indexes: IndexDto[];
  rules: RuleDto[];
  runs: RunDto[];
  entries: EntryDto[];
  finance: FinanceSummary;
};

export function emptyFinance(currentPeriod: string): FinanceSummary {
  return {
    currentPeriod,
    accruedIncome: 0,
    accruedExpense: 0,
    openReceivable: 0,
    collected: 0,
    unpaidExpense: 0,
    overdueTotal: 0,
    overdueCount: 0,
    byPeriod: [],
    byUnit: [],
    byIncomeCategory: [],
    byExpenseCategory: [],
    byCounterparty: [],
  };
}

export function emptySnapshot(reason: string): AccrualSnapshot {
  const currentPeriod = periodOf(new Date());
  return {
    available: false,
    reason,
    generatedAt: new Date().toISOString(),
    currentPeriod,
    lastCatchUpAt: null,
    units: [],
    indexes: [],
    rules: [],
    runs: [],
    entries: [],
    finance: emptyFinance(currentPeriod),
  };
}

function accumulate(map: Map<string, number>, key: string, value: number) {
  map.set(key, roundMoney((map.get(key) ?? 0) + value));
}

function buildFinance(entries: EntryDto[], units: UnitDto[], currentPeriod: string, today: string): FinanceSummary {
  const summary = emptyFinance(currentPeriod);

  const periodBuckets = new Map<string, { income: number; expense: number; collected: number; open: number }>();
  const unitAccrued = new Map<string, number>();
  const unitPaid = new Map<string, number>();
  const unitOverdue = new Map<string, number>();
  const incomeAccrued = new Map<string, number>();
  const incomeCollected = new Map<string, number>();
  const expenseAccrued = new Map<string, number>();
  const expensePaid = new Map<string, number>();
  const counterpartyAccrued = new Map<string, number>();
  const counterpartyPaid = new Map<string, number>();

  for (const entry of entries) {
    if (entry.status === "reversed") continue;

    const bucket = periodBuckets.get(entry.period) ?? { income: 0, expense: 0, collected: 0, open: 0 };
    const isPaid = entry.status === "paid";
    const openAmount = isPaid ? 0 : entry.amount;

    if (entry.direction === "income") {
      bucket.income = roundMoney(bucket.income + entry.amount);
      bucket.collected = roundMoney(bucket.collected + (isPaid ? entry.amount : 0));
      bucket.open = roundMoney(bucket.open + openAmount);

      accumulate(incomeAccrued, entry.category, entry.amount);
      if (isPaid) accumulate(incomeCollected, entry.category, entry.amount);

      if (entry.unitId) {
        accumulate(unitAccrued, entry.unitId, entry.amount);
        if (isPaid) accumulate(unitPaid, entry.unitId, entry.amount);
        else if (entry.dueDate < today) accumulate(unitOverdue, entry.unitId, entry.amount);
      }

      if (entry.period === currentPeriod) summary.accruedIncome = roundMoney(summary.accruedIncome + entry.amount);
      summary.collected = roundMoney(summary.collected + (isPaid ? entry.amount : 0));
      summary.openReceivable = roundMoney(summary.openReceivable + openAmount);
      if (!isPaid && entry.dueDate < today) {
        summary.overdueTotal = roundMoney(summary.overdueTotal + entry.amount);
        summary.overdueCount += 1;
      }
    } else {
      bucket.expense = roundMoney(bucket.expense + entry.amount);
      accumulate(expenseAccrued, entry.category, entry.amount);
      if (isPaid) accumulate(expensePaid, entry.category, entry.amount);

      const counterparty = entry.counterparty || "Tanımsız cari";
      accumulate(counterpartyAccrued, counterparty, entry.amount);
      if (isPaid) accumulate(counterpartyPaid, counterparty, entry.amount);

      if (entry.period === currentPeriod) summary.accruedExpense = roundMoney(summary.accruedExpense + entry.amount);
      summary.unpaidExpense = roundMoney(summary.unpaidExpense + openAmount);
    }

    periodBuckets.set(entry.period, bucket);
  }

  summary.byPeriod = [...periodBuckets.entries()]
    .map(([period, values]) => ({ period, ...values }))
    .sort((left, right) => comparePeriods(left.period, right.period));

  summary.byUnit = units
    .map((unit) => {
      const accrued = unitAccrued.get(unit.id) ?? 0;
      const paid = unitPaid.get(unit.id) ?? 0;
      return {
        unitId: unit.id,
        label: `${unit.block} / ${unit.doorNo}`,
        block: unit.block,
        doorNo: unit.doorNo,
        residentName: unit.residentName,
        accrued,
        paid,
        balance: roundMoney(paid - accrued),
        overdue: unitOverdue.get(unit.id) ?? 0,
      };
    })
    .sort((left, right) => left.balance - right.balance);

  summary.byIncomeCategory = [...incomeAccrued.entries()]
    .map(([category, accrued]) => {
      const collected = incomeCollected.get(category) ?? 0;
      return { category, accrued, collected, open: roundMoney(accrued - collected) };
    })
    .sort((left, right) => right.accrued - left.accrued);

  summary.byExpenseCategory = [...expenseAccrued.entries()]
    .map(([category, accrued]) => {
      const paid = expensePaid.get(category) ?? 0;
      return { category, accrued, paid, open: roundMoney(accrued - paid) };
    })
    .sort((left, right) => right.accrued - left.accrued);

  summary.byCounterparty = [...counterpartyAccrued.entries()]
    .map(([counterparty, accrued]) => {
      const paid = counterpartyPaid.get(counterparty) ?? 0;
      return { counterparty, accrued, paid, open: roundMoney(accrued - paid) };
    })
    .sort((left, right) => right.open - left.open);

  return summary;
}

/**
 * Tüm ekranların okuduğu anlık görüntüyü üretir.
 *
 * `runCatchUp` yalnız sayfa isteklerinde açıktır: eksik dönem varsa önce
 * kapatılır, sonra veri okunur. Böylece kullanıcı ekranı açtığında telafi
 * çoktan yapılmış olur.
 */
export async function buildSnapshot(
  siteId: string,
  options: { runCatchUp?: boolean } = {},
): Promise<AccrualSnapshot> {
  if (!siteId) return emptySnapshot("Kiracı bağlamı yok; oturum açılmadan canlı veri okunamaz.");

  let db;
  try {
    db = await getDb();
  } catch (error) {
    return emptySnapshot(describeDbError(error));
  }

  try {
    await ensureSchema(db);
    // Yeni kurulan bir kiracıda kurallar bu istekte doğar; telafi kısıtlaması
    // daha önce yazılmış bir zaman damgasına takılırsa panel kuralları olduğu
    // hâlde bomboş açılır. Seed gerçekten çalıştıysa kısıtlama atlanır.
    const seed = await ensureSeed(db, siteId);
    if (options.runCatchUp !== false) await ensureCatchUp(db, siteId, new Date(), { force: seed.seeded });
    await ensureDemoCollections(db, siteId, periodOf(new Date()));

    const [unitRows, indexRows, rateRows, ruleRows, runRows, entryRows, lastCatchUpAt] = await Promise.all([
      listUnits(db, siteId),
      listIndexDefinitions(db, siteId),
      listIndexRates(db, siteId),
      listRules(db, siteId),
      listRuns(db, siteId, 80),
      listEntries(db, siteId, 1500),
      readSystemState(db, siteId, "last_catchup_at"),
    ]);

    const now = new Date();
    const currentPeriod = periodOf(now);
    const today = now.toISOString().slice(0, 10);

    const units: UnitDto[] = unitRows.map((row) => ({
      id: row.id,
      block: row.block,
      doorNo: row.doorNo,
      residentName: row.residentName,
      residentRole: row.residentRole,
      duesGroup: row.duesGroup,
      shareRatio: row.shareRatio,
      active: row.active,
    }));

    const unitById = new Map(units.map((unit) => [unit.id, unit]));

    const indexes: IndexDto[] = indexRows.map((row) => {
      const rates = rateRows
        .filter((rate) => rate.indexId === row.id)
        .map((rate) => ({ id: rate.id, period: rate.period, rate: rate.rate, source: rate.source, note: rate.note }))
        .sort((left, right) => comparePeriods(right.period, left.period));

      return {
        id: row.id,
        code: row.code,
        name: row.name,
        kind: row.kind,
        description: row.description,
        active: row.active,
        rates,
        latestPeriod: rates[0]?.period ?? null,
        latestRate: rates[0]?.rate ?? null,
        linkedRuleCount: ruleRows.filter((rule) => rule.indexId === row.id).length,
      };
    });

    const rateInputs = rateRows.map((row) => ({ indexId: row.indexId, period: row.period, rate: row.rate }));

    const runs: RunDto[] = runRows.map((row) => ({
      id: row.id,
      ruleId: row.ruleId,
      ruleName: row.ruleName,
      period: row.period,
      trigger: row.trigger,
      status: row.status,
      entryCount: row.entryCount,
      totalAmount: row.totalAmount,
      unitAmount: row.unitAmount,
      appliedRate: row.appliedRate,
      error: row.error,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      reversedAt: row.reversedAt,
      reversedReason: row.reversedReason,
    }));

    const rules: RuleDto[] = ruleRows.map((row) => {
      const input = toRuleInput(row);
      const ruleRuns = runs.filter((run) => run.ruleId === row.id && run.status === "success");
      const completed = ruleRuns.map((run) => run.period);
      const pendingPeriods = duePeriods(input, now, completed);
      const lastRun = ruleRuns
        .slice()
        .sort((left, right) => comparePeriods(right.period, left.period))[0];

      const indexKind = indexes.find((entry) => entry.id === input.indexId)?.kind;
      const { rate } = cumulativeRate(input, rateInputs, currentPeriod, {
        expectMonthlyRates: input.rateMode === "index" && indexKind === "published",
      });

      return {
        ...input,
        indexCode: indexes.find((entry) => entry.id === input.indexId)?.code ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        pendingPeriods,
        completedCount: completed.length,
        lastRunPeriod: lastRun?.period ?? null,
        lastRunAt: lastRun?.finishedAt ?? null,
        nextPeriod: pendingPeriods[0] ?? null,
        currentRate: rate,
        currentAmount: applyRounding(row.baseAmount * (1 + rate / 100), input.rounding),
      };
    });

    const entries: EntryDto[] = entryRows.map((row) => {
      const unit = row.unitId ? unitById.get(row.unitId) : undefined;
      return {
        id: row.id,
        runId: row.runId,
        ruleId: row.ruleId,
        unitId: row.unitId,
        unitLabel: unit ? `${unit.block} / ${unit.doorNo}` : row.counterparty || "—",
        residentName: unit?.residentName ?? "",
        counterparty: row.counterparty,
        direction: row.direction,
        category: row.category,
        period: row.period,
        amount: row.amount,
        paidAmount: row.paidAmount,
        dueDate: row.dueDate,
        description: row.description,
        status: row.status,
        source: row.source,
      };
    });

    return {
      available: true,
      reason: "",
      generatedAt: now.toISOString(),
      currentPeriod,
      lastCatchUpAt,
      units,
      indexes,
      rules,
      runs,
      entries,
      finance: buildFinance(entries, units, currentPeriod, today),
    };
  } catch (error) {
    return emptySnapshot(describeDbError(error));
  }
}

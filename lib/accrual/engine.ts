/**
 * Periyodik tahakkuk motorunun saf çekirdeği.
 *
 * Bu dosyada veritabanı, ağ veya global saat yoktur; her şey argümandan gelir.
 * Amaç: dönem seçimi, oran çözümü ve fiş üretimi tek başına test edilebilsin.
 */

import {
  comparePeriods,
  dueDateOf,
  formatPeriodTr,
  periodIndex,
  periodOf,
  periodRange,
  runMomentOf,
} from "../period.ts";

export type Direction = "income" | "expense";
export type Frequency = "monthly" | "quarterly" | "yearly";
export type RateMode = "none" | "index" | "manual";
export type Rounding = "none" | "nearest-1" | "nearest-10" | "up-10" | "up-100";
export type TargetType = "all-units" | "block" | "dues-group" | "unit" | "current-account";

export type RuleInput = {
  id: string;
  name: string;
  direction: Direction;
  targetType: TargetType;
  targetRef: string;
  category: string;
  baseAmount: number;
  useShareRatio: boolean;
  indexId: string | null;
  rateMode: RateMode;
  manualRate: number;
  rounding: Rounding;
  frequency: Frequency;
  dayOfMonth: number;
  startPeriod: string;
  endPeriod: string | null;
  descriptionTemplate: string;
  status: string;
};

export type UnitInput = {
  id: string;
  block: string;
  doorNo: string;
  residentName: string;
  duesGroup: string;
  shareRatio: number;
  active: boolean;
};

export type RateInput = {
  indexId: string;
  period: string;
  rate: number;
};

export type PlannedEntry = {
  unitId: string | null;
  counterparty: string;
  direction: Direction;
  category: string;
  period: string;
  amount: number;
  dueDate: string;
  description: string;
};

export type RunPlan = {
  ruleId: string;
  ruleName: string;
  period: string;
  /** Baz tutara uygulanan birikimli artış yüzdesi */
  appliedRate: number;
  /** Artış uygulandıktan ve yuvarlandıktan sonraki birim tutar */
  unitAmount: number;
  totalAmount: number;
  entries: PlannedEntry[];
  /** Oran endeksten okunamadığı için 0 kabul edilen dönemler */
  missingRatePeriods: string[];
};

export const FREQUENCY_STEP: Record<Frequency, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  monthly: "Her ay",
  quarterly: "3 ayda bir",
  yearly: "Yılda bir",
};

export const ROUNDING_LABELS: Record<Rounding, string> = {
  none: "Yuvarlama yok",
  "nearest-1": "En yakın 1 ₺",
  "nearest-10": "En yakın 10 ₺",
  "up-10": "Yukarı 10 ₺",
  "up-100": "Yukarı 100 ₺",
};

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function applyRounding(value: number, mode: Rounding): number {
  switch (mode) {
    case "nearest-1":
      return Math.round(value);
    case "nearest-10":
      return Math.round(value / 10) * 10;
    case "up-10":
      return Math.ceil(value / 10) * 10;
    case "up-100":
      return Math.ceil(value / 100) * 100;
    default:
      return roundMoney(value);
  }
}

/** Kuralın bu dönemde tahakkuk üretip üretmeyeceği (sıklık + başlangıç + bitiş). */
export function isRulePeriod(rule: RuleInput, period: string): boolean {
  if (comparePeriods(period, rule.startPeriod) < 0) return false;
  if (rule.endPeriod && comparePeriods(period, rule.endPeriod) > 0) return false;
  const step = FREQUENCY_STEP[rule.frequency] ?? 1;
  return (periodIndex(period) - periodIndex(rule.startPeriod)) % step === 0;
}

/** Kuralın `upTo` dönemine kadar (dahil) planlanmış tüm dönemleri. */
export function scheduledPeriods(rule: RuleInput, upTo: string): string[] {
  if (comparePeriods(upTo, rule.startPeriod) < 0) return [];
  const last = rule.endPeriod && comparePeriods(rule.endPeriod, upTo) < 0 ? rule.endPeriod : upTo;
  return periodRange(rule.startPeriod, last).filter((period) => isRulePeriod(rule, period));
}

/**
 * Şu an itibarıyla çalıştırılması gereken ama henüz çalıştırılmamış dönemler.
 *
 * Telafi mantığının tamamı burada: sunucu aylarca kapalı kalsa bile geçmiş
 * dönemlerin tahakkuk anı geçtiği için hepsi sırayla listelenir. Zaten
 * tamamlanmış dönemler `completed` kümesiyle elenir; bu yüzden aynı çağrının
 * tekrarı yeni iş üretmez.
 */
export function duePeriods(rule: RuleInput, now: Date, completed: Iterable<string>): string[] {
  if (rule.status !== "active") return [];
  const done = new Set(completed);
  const horizon = scheduledPeriods(rule, periodOfHorizon(rule, now));
  return horizon.filter((period) => {
    if (done.has(period)) return false;
    return runMomentOf(period, rule.dayOfMonth).getTime() <= now.getTime();
  });
}

/**
 * Ufuk dönemi: içinde bulunulan dönemden ileriye bakmaya gerek yok. Kesin
 * kararı `runMomentOf` süzgeci veriyor, bu yalnızca taranacak aralığı sınırlar.
 */
function periodOfHorizon(rule: RuleInput, now: Date): string {
  const current = periodOf(now);
  if (!rule.endPeriod) return current;
  return comparePeriods(rule.endPeriod, current) < 0 ? rule.endPeriod : current;
}

/**
 * Kuralın `period` dönemi için birikimli artış yüzdesi.
 *
 * Endeks modunda başlangıç döneminden SONRAKİ her oran satırı bileşik uygulanır:
 * baz tutar startPeriod'un tutarıdır, sonraki her yayımlanan oran onun üzerine biner.
 * Bu yüzden bir oran satırı düzeltildiğinde o endekse bağlı tüm kurallar
 * otomatik olarak yeni tutarı üretir — oran kuralın içine kopyalanmaz.
 */
export function cumulativeRate(
  rule: RuleInput,
  rates: RateInput[],
  period: string,
  options: { expectMonthlyRates?: boolean } = {},
): { rate: number; missingRatePeriods: string[] } {
  if (rule.rateMode === "none") return { rate: 0, missingRatePeriods: [] };

  if (rule.rateMode === "manual") {
    // Elle girilen oran tek seferlik artıştır: başlangıç döneminde uygulanmaz.
    const rate = comparePeriods(period, rule.startPeriod) > 0 ? rule.manualRate : 0;
    return { rate: roundMoney(rate), missingRatePeriods: [] };
  }

  if (!rule.indexId) return { rate: 0, missingRatePeriods: [] };

  const applicable = rates
    .filter((entry) => entry.indexId === rule.indexId)
    .filter(
      (entry) =>
        comparePeriods(entry.period, rule.startPeriod) > 0 && comparePeriods(entry.period, period) <= 0,
    )
    .sort((left, right) => comparePeriods(left.period, right.period));

  // Yayımlanan (aylık) endekslerde eksik ay gerçek bir veri boşluğudur ve
  // uyarılmalıdır. Sabit endekslerde ise yalnızca zam yapılan aylara satır
  // girilir; oransız aylar boşluk değil, kasıtlı %0'dır.
  const covered = new Set(applicable.map((entry) => entry.period));
  const missingRatePeriods = options.expectMonthlyRates
    ? periodRange(rule.startPeriod, period)
        .slice(1)
        .filter((candidate) => !covered.has(candidate))
    : [];

  const factor = applicable.reduce((carry, entry) => carry * (1 + entry.rate / 100), 1);
  return { rate: roundMoney((factor - 1) * 100), missingRatePeriods };
}

/** Kuralın hedeflediği bağımsız bölümler. */
export function targetsFor(rule: RuleInput, units: UnitInput[]): UnitInput[] {
  const active = units.filter((unit) => unit.active);
  switch (rule.targetType) {
    case "block":
      return active.filter((unit) => unit.block === rule.targetRef);
    case "dues-group":
      return active.filter((unit) => unit.duesGroup === rule.targetRef);
    case "unit":
      return active.filter((unit) => unit.id === rule.targetRef);
    case "current-account":
      return [];
    default:
      return active;
  }
}

export function renderDescription(
  template: string,
  context: { period: string; ruleName: string; block?: string; doorNo?: string; residentName?: string; amount?: number },
): string {
  const replacements: Record<string, string> = {
    "{donem}": formatPeriodTr(context.period),
    "{kural}": context.ruleName,
    "{blok}": context.block ?? "",
    "{kapi}": context.doorNo ?? "",
    "{sakin}": context.residentName ?? "",
    "{tutar}": context.amount === undefined ? "" : formatAmount(context.amount),
  };

  return Object.entries(replacements)
    .reduce((carry, [token, value]) => carry.split(token).join(value), template)
    .replace(/\s+/g, " ")
    .trim();
}

export function formatAmount(value: number): string {
  return `₺${new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value)}`;
}

/** Bir kuralın tek dönem için üreteceği fişleri hesaplar. Yan etkisizdir. */
export function planRun(
  rule: RuleInput,
  units: UnitInput[],
  rates: RateInput[],
  period: string,
  options: { expectMonthlyRates?: boolean } = {},
): RunPlan {
  const { rate, missingRatePeriods } = cumulativeRate(rule, rates, period, options);
  const rawUnitAmount = rule.baseAmount * (1 + rate / 100);
  const unitAmount = applyRounding(rawUnitAmount, rule.rounding);
  const dueDate = dueDateOf(period, rule.dayOfMonth);

  const entries: PlannedEntry[] = [];

  if (rule.targetType === "current-account") {
    entries.push({
      unitId: null,
      counterparty: rule.targetRef || rule.name,
      direction: rule.direction,
      category: rule.category,
      period,
      amount: unitAmount,
      dueDate,
      description: renderDescription(rule.descriptionTemplate, {
        period,
        ruleName: rule.name,
        amount: unitAmount,
      }),
    });
  } else {
    for (const unit of targetsFor(rule, units)) {
      const amount = applyRounding(
        rule.useShareRatio ? rawUnitAmount * unit.shareRatio : rawUnitAmount,
        rule.rounding,
      );
      entries.push({
        unitId: unit.id,
        counterparty: "",
        direction: rule.direction,
        category: rule.category,
        period,
        amount,
        dueDate,
        description: renderDescription(rule.descriptionTemplate, {
          period,
          ruleName: rule.name,
          block: unit.block,
          doorNo: unit.doorNo,
          residentName: unit.residentName,
          amount,
        }),
      });
    }
  }

  return {
    ruleId: rule.id,
    ruleName: rule.name,
    period,
    appliedRate: rate,
    unitAmount,
    totalAmount: roundMoney(entries.reduce((carry, entry) => carry + entry.amount, 0)),
    entries,
    missingRatePeriods,
  };
}

/** Bir kuralın bekleyen tüm dönemleri için plan üretir (telafi önizlemesi). */
export function planCatchUp(
  rule: RuleInput,
  units: UnitInput[],
  rates: RateInput[],
  now: Date,
  completed: Iterable<string>,
  options: { expectMonthlyRates?: boolean } = {},
): RunPlan[] {
  return duePeriods(rule, now, completed).map((period) =>
    planRun(rule, units, rates, period, options),
  );
}

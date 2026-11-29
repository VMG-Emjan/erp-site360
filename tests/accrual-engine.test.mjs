import assert from "node:assert/strict";
import test from "node:test";

import {
  applyRounding,
  cumulativeRate,
  duePeriods,
  isRulePeriod,
  planCatchUp,
  planRun,
  renderDescription,
  scheduledPeriods,
} from "../lib/accrual/engine.ts";
import {
  addPeriods,
  clampDayOfMonth,
  comparePeriods,
  dueDateOf,
  formatPeriodTr,
  periodOf,
  periodRange,
  runMomentOf,
} from "../lib/period.ts";

const baseRule = {
  id: "rule-aidat",
  name: "Aylık aidat",
  direction: "income",
  targetType: "all-units",
  targetRef: "",
  category: "Aidat",
  baseAmount: 3500,
  useShareRatio: false,
  indexId: null,
  rateMode: "none",
  manualRate: 0,
  rounding: "none",
  frequency: "monthly",
  dayOfMonth: 1,
  startPeriod: "2026-06",
  endPeriod: null,
  descriptionTemplate: "{donem} {kural}",
  status: "active",
};

const units = [
  { id: "u1", block: "A Blok", doorNo: "1", residentName: "Şahnur Akışık", duesGroup: "Standart", shareRatio: 1, active: true },
  { id: "u2", block: "A Blok", doorNo: "2", residentName: "Burcu Önür", duesGroup: "Standart", shareRatio: 1.2, active: true },
  { id: "u3", block: "B Blok", doorNo: "1", residentName: "Alp Aybar", duesGroup: "Dükkan", shareRatio: 2, active: true },
  { id: "u4", block: "B Blok", doorNo: "2", residentName: "Cem Tütüncü", duesGroup: "Standart", shareRatio: 1, active: false },
];

const rule = (patch = {}) => ({ ...baseRule, ...patch });

test("dönem anahtarı UTC değil Europe/Istanbul takviminden okunur", () => {
  // 31 Ağustos 21:30 UTC = 1 Eylül 00:30 Istanbul → dönem Eylül olmalı.
  assert.equal(periodOf(new Date("2026-08-31T21:30:00Z")), "2026-09");
  assert.equal(periodOf(new Date("2026-08-31T20:30:00Z")), "2026-08");
  assert.equal(periodOf(new Date("2026-01-15T12:00:00Z")), "2026-01");
});

test("dönem aritmetiği yıl sınırında doğru çalışır", () => {
  assert.equal(addPeriods("2026-12", 1), "2027-01");
  assert.equal(addPeriods("2026-01", -1), "2025-12");
  assert.ok(comparePeriods("2026-01", "2025-12") > 0);
  assert.deepEqual(periodRange("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.equal(formatPeriodTr("2026-08"), "Ağustos 2026");
});

test("ayın 1'i 03:00 Europe/Istanbul gerçek UTC anına çevrilir", () => {
  // Türkiye kalıcı UTC+3: yerel 03:00 = 00:00 UTC.
  assert.equal(runMomentOf("2026-09", 1).toISOString(), "2026-09-01T00:00:00.000Z");
  assert.equal(runMomentOf("2026-01", 1).toISOString(), "2026-01-01T00:00:00.000Z");
});

test("kısa aylarda gün numarası ay sonuna kırpılır", () => {
  assert.equal(clampDayOfMonth("2026-02", 31), 28);
  assert.equal(clampDayOfMonth("2028-02", 31), 29);
  assert.equal(dueDateOf("2026-02", 31), "2026-02-28");
  assert.equal(dueDateOf("2026-08", 15), "2026-08-15");
});

test("aylık kural tahakkuk anı geçen tüm dönemleri listeler", () => {
  const now = new Date("2026-09-01T00:00:00Z"); // tam 03:00 Istanbul
  assert.deepEqual(duePeriods(rule(), now, []), ["2026-06", "2026-07", "2026-08", "2026-09"]);
});

test("tahakkuk anı gelmeden dönem çalıştırılmaz", () => {
  const now = new Date("2026-08-31T23:59:00Z"); // 1 Eylül 02:59 Istanbul
  assert.deepEqual(duePeriods(rule(), now, []), ["2026-06", "2026-07", "2026-08"]);
});

test("tamamlanmış dönemler tekrar üretilmez (idempotency)", () => {
  const now = new Date("2026-09-01T00:00:00Z");
  const completed = ["2026-06", "2026-07", "2026-08", "2026-09"];
  assert.deepEqual(duePeriods(rule(), now, completed), []);
});

test("sunucu kapalı kaldıysa kaçırılan dönemler telafi edilir", () => {
  const now = new Date("2026-11-05T09:00:00Z");
  const completed = ["2026-06", "2026-07"];
  assert.deepEqual(duePeriods(rule(), now, completed), ["2026-08", "2026-09", "2026-10", "2026-11"]);
});

test("duraklatılan kural hiçbir dönem üretmez", () => {
  const now = new Date("2026-11-05T09:00:00Z");
  assert.deepEqual(duePeriods(rule({ status: "paused" }), now, []), []);
});

test("bitiş dönemi geçmiş kural yeni dönem üretmez", () => {
  const now = new Date("2026-11-05T09:00:00Z");
  assert.deepEqual(duePeriods(rule({ endPeriod: "2026-07" }), now, []), ["2026-06", "2026-07"]);
});

test("3 aylık ve yıllık sıklık başlangıç ayına göre hizalanır", () => {
  const quarterly = rule({ frequency: "quarterly" });
  assert.deepEqual(scheduledPeriods(quarterly, "2027-03"), ["2026-06", "2026-09", "2026-12", "2027-03"]);
  assert.ok(isRulePeriod(quarterly, "2026-09"));
  assert.ok(!isRulePeriod(quarterly, "2026-10"));

  const yearly = rule({ frequency: "yearly" });
  assert.deepEqual(scheduledPeriods(yearly, "2028-01"), ["2026-06", "2027-06"]);
});

test("ayın 15'inde çalışan kural o gün 03:00'ten önce tetiklenmez", () => {
  const monthly15 = rule({ dayOfMonth: 15, startPeriod: "2026-08" });
  assert.deepEqual(duePeriods(monthly15, new Date("2026-08-15T00:00:00Z"), []), ["2026-08"]);
  assert.deepEqual(duePeriods(monthly15, new Date("2026-08-14T23:59:00Z"), []), []);
});

test("endeks oranları bileşik uygulanır ve baz tutar kuralda kalır", () => {
  const rates = [
    { indexId: "tufe", period: "2026-06", rate: 99 }, // başlangıç dönemi: uygulanmaz
    { indexId: "tufe", period: "2026-07", rate: 2 },
    { indexId: "tufe", period: "2026-08", rate: 3 },
    { indexId: "tufe", period: "2026-09", rate: 1 },
    { indexId: "baska", period: "2026-07", rate: 50 }, // başka endeks: karışmaz
  ];
  const indexed = rule({ rateMode: "index", indexId: "tufe" });

  assert.equal(cumulativeRate(indexed, rates, "2026-06").rate, 0);
  assert.equal(cumulativeRate(indexed, rates, "2026-07").rate, 2);
  assert.equal(cumulativeRate(indexed, rates, "2026-08").rate, 5.06); // 1.02 * 1.03
  assert.equal(cumulativeRate(indexed, rates, "2026-09").rate, 6.11); // * 1.01
});

test("oran satırı değişince bağlı kuralın tutarı tek yerden güncellenir", () => {
  const indexed = rule({ rateMode: "index", indexId: "tufe", rounding: "nearest-1" });
  const before = planRun(indexed, units, [{ indexId: "tufe", period: "2026-07", rate: 10 }], "2026-07");
  const after = planRun(indexed, units, [{ indexId: "tufe", period: "2026-07", rate: 25 }], "2026-07");

  assert.equal(before.unitAmount, 3850);
  assert.equal(after.unitAmount, 4375);
  assert.equal(after.appliedRate, 25);
});

test("yayımlanan endekste eksik ay uyarılır, sabit endekste uyarılmaz", () => {
  const indexed = rule({ rateMode: "index", indexId: "tufe" });
  const rates = [{ indexId: "tufe", period: "2026-09", rate: 4 }];

  const strict = cumulativeRate(indexed, rates, "2026-09", { expectMonthlyRates: true });
  assert.deepEqual(strict.missingRatePeriods, ["2026-07", "2026-08"]);

  const lenient = cumulativeRate(indexed, rates, "2026-09");
  assert.deepEqual(lenient.missingRatePeriods, []);
  assert.equal(lenient.rate, 4);
});

test("elle oran tek seferlik artıştır, başlangıç döneminde uygulanmaz", () => {
  const manual = rule({ rateMode: "manual", manualRate: 10 });
  assert.equal(cumulativeRate(manual, [], "2026-06").rate, 0);
  assert.equal(cumulativeRate(manual, [], "2026-07").rate, 10);
  assert.equal(cumulativeRate(manual, [], "2027-07").rate, 10);
});

test("yuvarlama modları beklendiği gibi çalışır", () => {
  assert.equal(applyRounding(3641.25, "none"), 3641.25);
  assert.equal(applyRounding(3641.25, "nearest-1"), 3641);
  assert.equal(applyRounding(3641.25, "nearest-10"), 3640);
  assert.equal(applyRounding(3641.25, "up-10"), 3650);
  assert.equal(applyRounding(3641.25, "up-100"), 3700);
});

test("hedef seçimi pasif meskeni ve diğer blokları dışarıda bırakır", () => {
  const all = planRun(rule(), units, [], "2026-06");
  assert.equal(all.entries.length, 3); // u4 pasif

  const blockOnly = planRun(rule({ targetType: "block", targetRef: "B Blok" }), units, [], "2026-06");
  assert.equal(blockOnly.entries.length, 1);
  assert.equal(blockOnly.entries[0].unitId, "u3");

  const groupOnly = planRun(rule({ targetType: "dues-group", targetRef: "Dükkan" }), units, [], "2026-06");
  assert.equal(groupOnly.entries.length, 1);

  const single = planRun(rule({ targetType: "unit", targetRef: "u2" }), units, [], "2026-06");
  assert.equal(single.entries.length, 1);
  assert.equal(single.entries[0].unitId, "u2");
});

test("cari hedefli gider kuralı tek fiş üretir", () => {
  const expense = rule({
    id: "rule-asansor",
    name: "Asansör bakımı",
    direction: "expense",
    targetType: "current-account",
    targetRef: "ABC Asansör Ltd.",
    category: "Bakım",
    baseAmount: 7250,
    dayOfMonth: 15,
  });
  const plan = planRun(expense, units, [], "2026-08");

  assert.equal(plan.entries.length, 1);
  assert.equal(plan.entries[0].unitId, null);
  assert.equal(plan.entries[0].counterparty, "ABC Asansör Ltd.");
  assert.equal(plan.entries[0].direction, "expense");
  assert.equal(plan.entries[0].dueDate, "2026-08-15");
  assert.equal(plan.totalAmount, 7250);
});

test("arsa payı seçiliyse tutar mesken payıyla çarpılır", () => {
  const shared = rule({ useShareRatio: true, rounding: "nearest-1" });
  const plan = planRun(shared, units, [], "2026-06");
  const amounts = plan.entries.map((entry) => entry.amount).sort((a, b) => a - b);

  assert.deepEqual(amounts, [3500, 4200, 7000]);
  assert.equal(plan.totalAmount, 14700);
});

test("açıklama şablonu dönem ve mesken bilgilerini yerine koyar", () => {
  const templated = rule({ descriptionTemplate: "{donem} {kural} · {blok} {kapi} · {sakin} · {tutar}" });
  const plan = planRun(templated, units, [], "2026-06");

  assert.equal(
    plan.entries[0].description,
    "Haziran 2026 Aylık aidat · A Blok 1 · Şahnur Akışık · ₺3.500",
  );
  assert.equal(renderDescription("{donem} {kural}", { period: "2026-12", ruleName: "Test" }), "Aralık 2026 Test");
});

test("telafi planı her bekleyen dönem için ayrı fiş seti üretir", () => {
  const indexed = rule({ rateMode: "index", indexId: "tufe", rounding: "nearest-1" });
  const rates = [
    { indexId: "tufe", period: "2026-07", rate: 10 },
    { indexId: "tufe", period: "2026-08", rate: 10 },
  ];
  const plans = planCatchUp(indexed, units, rates, new Date("2026-08-10T09:00:00Z"), ["2026-06"]);

  assert.deepEqual(plans.map((plan) => plan.period), ["2026-07", "2026-08"]);
  assert.deepEqual(plans.map((plan) => plan.unitAmount), [3850, 4235]);
  assert.equal(plans[0].entries.length, 3);
  assert.equal(plans[1].totalAmount, 12705);
});

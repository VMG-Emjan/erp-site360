/**
 * Canlı veri → mevcut ekran yapılandırmaları.
 *
 * Site360 ekranları `TableConfig` / `ReportConfig` okuyan genel bileşenlerdir.
 * Bu dosya, tahakkuk motorunun ürettiği gerçek kayıtları aynı şekle çevirir;
 * böylece finans ve rapor ekranları yeniden yazılmadan D1'e bağlanır.
 *
 * Buradaki id listesi "canlı ekranlar"ın tek kaynağıdır. Listede olmayan bir
 * ekran demo verisiyle çalışmaya devam eder ve rozetinde DEMO VERİ yazar.
 */

import type { ReportConfig, Stat, TableConfig } from "./site360-content";
import type { AccrualSnapshot } from "@/lib/accrual/snapshot";
import { formatCount, formatPercent, formatSignedTry, formatTry, ratio } from "@/lib/format";
import { formatDateTr, formatPeriodShortTr, formatPeriodTr } from "@/lib/period";

const EMPTY_FILTERS: [string, string[]][] = [];

function statLine(label: string, value: string, meta: string): Stat {
  return [label, value, meta];
}

function periodLabels(snapshot: AccrualSnapshot, count = 6) {
  return snapshot.finance.byPeriod.slice(-count);
}

/** Grafik çubukları 0-100 aralığına ölçeklenir. */
function scale(values: number[]): number[] {
  const peak = Math.max(...values, 0);
  if (peak <= 0) return values.map(() => 0);
  return values.map((value) => Math.round((value / peak) * 100));
}

export const LIVE_TABLE_SCREENS = [
  "person-list",
  "independent-income",
  "expense-list",
  "expense-unpaid",
  "current-panel",
  "income-types",
  "expense-types",
  "enforcement",
] as const;

export const LIVE_REPORT_SCREENS = [
  "report-debt-detail",
  "report-income-balances",
  "report-periodic-debts",
  "report-overdue",
  "report-expense-distribution",
  "report-unit-finance",
  "report-current-debts",
  "report-income-expense",
  "report-profit-loss",
] as const;

export function liveTableConfig(screenId: string, snapshot: AccrualSnapshot): TableConfig | null {
  if (!snapshot.available) return null;
  const { finance, entries, units } = snapshot;
  const periodLabel = formatPeriodTr(snapshot.currentPeriod);

  switch (screenId) {
    case "person-list": {
      const balanceByUnit = new Map(finance.byUnit.map((row) => [row.unitId, row]));
      return {
        headline: "Kişi listesi",
        helper: "Mesken kayıtları ve tahakkuk motorundan gelen güncel bakiyeler",
        action: "Kişi ekle",
        stats: [
          statLine("Kayıtlı kişi", formatCount(units.length), `${new Set(units.map((unit) => unit.block)).size} blok`),
          statLine("Borçlu mesken", formatCount(finance.byUnit.filter((row) => row.balance < 0).length), "Açık bakiye"),
          statLine("Toplam alacak", formatTry(finance.openReceivable), "Tahsil edilmemiş"),
        ],
        filters: [["Rol", ["Tümü", "Malik", "Kiracı"]], ["Blok", ["Tümü", ...new Set(units.map((unit) => unit.block))]]],
        columns: ["Blok", "Kapı", "Ad soyad", "Rol", "Aidat grubu", "Bakiye"],
        rows: units.map((unit) => [
          unit.block,
          unit.doorNo,
          unit.residentName,
          unit.residentRole,
          unit.duesGroup,
          formatSignedTry(balanceByUnit.get(unit.id)?.balance ?? 0),
        ]),
      };
    }

    case "independent-income": {
      const income = entries.filter((entry) => entry.direction === "income");
      return {
        headline: "Bağımsız gelir listesi",
        helper: "Motorun ürettiği mesken bazlı gelir tahakkukları",
        action: "Gelir ekle",
        stats: [
          statLine("Tahakkuk", formatTry(income.reduce((carry, entry) => carry + entry.amount, 0)), `${income.length} kayıt`),
          statLine("Tahsil edilen", formatTry(finance.collected), formatPercent(ratio(finance.collected, finance.collected + finance.openReceivable))),
          statLine("Açık bakiye", formatTry(finance.openReceivable), `${income.filter((entry) => entry.status === "open").length} açık kayıt`),
        ],
        filters: [
          ["Durum", ["Tümü", "Açık", "Ödendi"]],
          ["Gelir türü", ["Tümü", ...new Set(income.map((entry) => entry.category))]],
        ],
        columns: ["Dönem", "Mesken", "Sakin", "Gelir türü", "Vade", "Tutar", "Durum"],
        rows: income.slice(0, 400).map((entry) => [
          formatPeriodShortTr(entry.period),
          entry.unitLabel,
          entry.residentName,
          entry.category,
          formatDateTr(entry.dueDate),
          formatTry(entry.amount),
          entry.status === "paid" ? "Ödendi" : "Açık",
        ]),
      };
    }

    case "expense-list":
    case "expense-unpaid": {
      const onlyOpen = screenId === "expense-unpaid";
      const expenses = entries.filter(
        (entry) => entry.direction === "expense" && (!onlyOpen || entry.status !== "paid"),
      );
      const total = expenses.reduce((carry, entry) => carry + entry.amount, 0);
      return {
        headline: onlyOpen ? "Ödenmemiş giderler" : "Tüm gider listesi",
        helper: onlyOpen
          ? "Vadesi yaklaşan ve geçen otomatik gider tahakkukları"
          : "Motorun ürettiği tüm gider hareketleri",
        action: "Gider ekle",
        stats: [
          statLine("Kayıt", formatCount(expenses.length), periodLabel),
          statLine("Toplam", formatTry(total), onlyOpen ? "Ödenmemiş" : "Tahakkuk"),
          statLine("Ödenmemiş", formatTry(finance.unpaidExpense), `${entries.filter((entry) => entry.direction === "expense" && entry.status === "open").length} açık`),
        ],
        filters: [
          ["Gider türü", ["Tümü", ...new Set(expenses.map((entry) => entry.category))]],
          ["Cari", ["Tümü", ...new Set(expenses.map((entry) => entry.counterparty || "Tanımsız cari"))]],
        ],
        columns: ["Dönem", "Cari", "Gider türü", "Açıklama", "Vade", "Tutar", "Durum"],
        rows: expenses.slice(0, 400).map((entry) => [
          formatPeriodShortTr(entry.period),
          entry.counterparty || "Tanımsız cari",
          entry.category,
          entry.description,
          formatDateTr(entry.dueDate),
          formatTry(entry.amount),
          entry.status === "paid" ? "Ödendi" : "Açık",
        ]),
      };
    }

    case "current-panel": {
      const rows = finance.byCounterparty;
      return {
        headline: "Detaylı cari paneli",
        helper: "Otomatik gider kurallarından oluşan cari bakiyeler",
        action: "Cari ekle",
        stats: [
          statLine("Cari sayısı", formatCount(rows.length), "Gider kurallarından"),
          statLine("Toplam borç", formatTry(rows.reduce((carry, row) => carry + row.open, 0)), "Ödenmemiş"),
          statLine("Ödenen", formatTry(rows.reduce((carry, row) => carry + row.paid, 0)), "Kapatılmış"),
        ],
        filters: EMPTY_FILTERS,
        columns: ["Cari ünvan", "Tahakkuk", "Ödenen", "Kalan borç", "Durum"],
        rows: rows.map((row) => [
          row.counterparty,
          formatTry(row.accrued),
          formatTry(row.paid),
          formatTry(row.open),
          row.open > 0 ? "Açık" : "Kapalı",
        ]),
      };
    }

    case "income-types": {
      const rows = finance.byIncomeCategory;
      return {
        headline: "Gelir türleri",
        helper: "Tahakkuk motorunun kullandığı gelir kalemleri ve gerçekleşen tutarlar",
        action: "Gelir türü ekle",
        stats: [
          statLine("Gelir türü", formatCount(rows.length), "Kurallardan türedi"),
          statLine("Tahakkuk", formatTry(rows.reduce((carry, row) => carry + row.accrued, 0)), "Tüm dönemler"),
          statLine("Tahsilat", formatTry(rows.reduce((carry, row) => carry + row.collected, 0)), "Kapatılan"),
        ],
        filters: EMPTY_FILTERS,
        columns: ["Gelir türü", "Tahakkuk", "Tahsilat", "Kalan", "Tahsilat oranı"],
        rows: rows.map((row) => [
          row.category,
          formatTry(row.accrued),
          formatTry(row.collected),
          formatTry(row.open),
          formatPercent(ratio(row.collected, row.accrued)),
        ]),
      };
    }

    case "expense-types": {
      const rows = finance.byExpenseCategory;
      return {
        headline: "Gider türleri",
        helper: "Otomatik gider kurallarının hesap kalemleri",
        action: "Gider türü ekle",
        stats: [
          statLine("Gider türü", formatCount(rows.length), "Kurallardan türedi"),
          statLine("Tahakkuk", formatTry(rows.reduce((carry, row) => carry + row.accrued, 0)), "Tüm dönemler"),
          statLine("Ödenmemiş", formatTry(rows.reduce((carry, row) => carry + row.open, 0)), "Açık bakiye"),
        ],
        filters: EMPTY_FILTERS,
        columns: ["Gider türü", "Tahakkuk", "Ödenen", "Kalan", "Ödeme oranı"],
        rows: rows.map((row) => [
          row.category,
          formatTry(row.accrued),
          formatTry(row.paid),
          formatTry(row.open),
          formatPercent(ratio(row.paid, row.accrued)),
        ]),
      };
    }

    case "enforcement": {
      const overdue = finance.byUnit.filter((row) => row.overdue > 0);
      return {
        headline: "İcra takibi",
        helper: "Vadesi geçmiş tahakkukları olan meskenler",
        action: "Dosya aç",
        stats: [
          statLine("Takipteki mesken", formatCount(overdue.length), "Vadesi geçmiş"),
          statLine("Toplam alacak", formatTry(finance.overdueTotal), `${finance.overdueCount} fiş`),
          statLine("En yüksek", formatTry(overdue[0]?.overdue ?? 0), overdue[0]?.label ?? "—"),
        ],
        filters: EMPTY_FILTERS,
        columns: ["Mesken", "Sakin", "Vadesi geçen", "Toplam bakiye", "Durum"],
        rows: overdue.map((row) => [
          row.label,
          row.residentName,
          formatTry(row.overdue),
          formatSignedTry(row.balance),
          "Takipte",
        ]),
      };
    }

    default:
      return null;
  }
}

export function liveReportConfig(screenId: string, snapshot: AccrualSnapshot): ReportConfig | null {
  if (!snapshot.available) return null;
  const { finance } = snapshot;
  const recent = periodLabels(snapshot);
  const monthLabels = recent.map((row) => formatPeriodShortTr(row.period).split(" ")[0]);

  switch (screenId) {
    case "report-debt-detail": {
      const debtors = finance.byUnit.filter((row) => row.balance < 0);
      const blocks = [...new Set(finance.byUnit.map((row) => row.block))];
      return {
        metrics: [
          statLine("Toplam borç", formatTry(finance.openReceivable), `${debtors.length} mesken`),
          statLine("Vadesi geçen", formatTry(finance.overdueTotal), `${finance.overdueCount} fiş`),
          statLine(
            "Ortalama borç",
            formatTry(debtors.length ? finance.openReceivable / debtors.length : 0),
            "Borçlu başına",
          ),
        ],
        chartLabels: blocks,
        chartValues: scale(
          blocks.map((block) =>
            finance.byUnit
              .filter((row) => row.block === block)
              .reduce((carry, row) => carry + Math.max(0, -row.balance), 0),
          ),
        ),
        columns: ["Blok", "Kapı", "Sakin", "Tahakkuk", "Ödeme", "Bakiye"],
        rows: debtors.map((row) => [
          row.block,
          row.doorNo,
          row.residentName,
          formatTry(row.accrued),
          formatTry(row.paid),
          formatSignedTry(row.balance),
        ]),
      };
    }

    case "report-income-balances": {
      const rows = finance.byIncomeCategory;
      const total = rows.reduce((carry, row) => carry + row.accrued, 0);
      return {
        metrics: [
          statLine("Gelir türü", formatCount(rows.length), "Aktif"),
          statLine("Tahakkuk", formatTry(total), "Tüm dönemler"),
          statLine("Kalan bakiye", formatTry(finance.openReceivable), formatPercent(ratio(finance.openReceivable, total))),
        ],
        chartLabels: rows.map((row) => row.category),
        chartValues: scale(rows.map((row) => row.accrued)),
        columns: ["Gelir türü", "Tahakkuk", "Tahsilat", "Kalan", "Oran"],
        rows: rows.map((row) => [
          row.category,
          formatTry(row.accrued),
          formatTry(row.collected),
          formatTry(row.open),
          formatPercent(ratio(row.collected, row.accrued)),
        ]),
      };
    }

    case "report-periodic-debts": {
      const total = finance.byPeriod.reduce((carry, row) => carry + row.income, 0);
      return {
        metrics: [
          statLine("Toplam tahakkuk", formatTry(total), `${finance.byPeriod.length} dönem`),
          statLine("Tahsil edilen", formatTry(finance.collected), formatPercent(ratio(finance.collected, total))),
          statLine("Kalan", formatTry(finance.openReceivable), formatPeriodTr(snapshot.currentPeriod) + " dahil"),
        ],
        chartLabels: monthLabels,
        chartValues: scale(recent.map((row) => row.income)),
        columns: ["Dönem", "Tahakkuk", "Tahsilat", "Kalan", "Oran"],
        rows: finance.byPeriod
          .slice()
          .reverse()
          .map((row) => [
            formatPeriodTr(row.period),
            formatTry(row.income),
            formatTry(row.collected),
            formatTry(row.open),
            formatPercent(ratio(row.collected, row.income)),
          ]),
      };
    }

    case "report-overdue": {
      const overdue = finance.byUnit.filter((row) => row.overdue > 0);
      return {
        metrics: [
          statLine("Vadesi geçen", `${formatCount(overdue.length)} mesken`, formatTry(finance.overdueTotal)),
          statLine("Açık fiş", formatCount(finance.overdueCount), "Vadesi dolmuş"),
          statLine("En yüksek", formatTry(overdue[0]?.overdue ?? 0), overdue[0]?.label ?? "—"),
        ],
        chartLabels: overdue.slice(0, 5).map((row) => row.label),
        chartValues: scale(overdue.slice(0, 5).map((row) => row.overdue)),
        columns: ["Mesken", "Sakin", "Vadesi geçen", "Toplam tahakkuk", "Bakiye"],
        rows: overdue.map((row) => [
          row.label,
          row.residentName,
          formatTry(row.overdue),
          formatTry(row.accrued),
          formatSignedTry(row.balance),
        ]),
      };
    }

    case "report-expense-distribution": {
      const rows = finance.byExpenseCategory;
      const total = rows.reduce((carry, row) => carry + row.accrued, 0);
      return {
        metrics: [
          statLine("Toplam gider", formatTry(total), `${rows.length} kalem`),
          statLine("En yüksek grup", rows[0]?.category ?? "—", formatPercent(ratio(rows[0]?.accrued ?? 0, total))),
          statLine("Ödenmemiş", formatTry(finance.unpaidExpense), "Açık bakiye"),
        ],
        chartLabels: rows.map((row) => row.category),
        chartValues: scale(rows.map((row) => row.accrued)),
        columns: ["Gider grubu", "Tahakkuk", "Ödenen", "Kalan", "Toplam payı"],
        rows: rows.map((row) => [
          row.category,
          formatTry(row.accrued),
          formatTry(row.paid),
          formatTry(row.open),
          formatPercent(ratio(row.accrued, total)),
        ]),
      };
    }

    case "report-unit-finance": {
      const focus = finance.byUnit[0];
      const unitEntries = snapshot.entries
        .filter((entry) => entry.unitId && entry.unitId === focus?.unitId)
        .slice(0, 24);
      return {
        metrics: [
          statLine("Mesken", focus?.label ?? "—", focus?.residentName ?? ""),
          statLine("Toplam borç", formatTry(Math.max(0, -(focus?.balance ?? 0))), `${unitEntries.length} kalem`),
          statLine("Ödenen", formatTry(focus?.paid ?? 0), "Tahsil edilen"),
        ],
        chartLabels: [...new Set(unitEntries.map((entry) => entry.category))],
        chartValues: scale(
          [...new Set(unitEntries.map((entry) => entry.category))].map((category) =>
            unitEntries
              .filter((entry) => entry.category === category)
              .reduce((carry, entry) => carry + entry.amount, 0),
          ),
        ),
        columns: ["Dönem", "İşlem", "Vade", "Tutar", "Durum"],
        rows: unitEntries.map((entry) => [
          formatPeriodTr(entry.period),
          entry.description,
          formatDateTr(entry.dueDate),
          formatTry(entry.amount),
          entry.status === "paid" ? "Ödendi" : "Açık",
        ]),
      };
    }

    case "report-current-debts": {
      const rows = finance.byCounterparty;
      return {
        metrics: [
          statLine("Borçlu cari", formatCount(rows.filter((row) => row.open > 0).length), formatTry(finance.unpaidExpense)),
          statLine("Toplam tahakkuk", formatTry(rows.reduce((carry, row) => carry + row.accrued, 0)), "Gider kuralları"),
          statLine("Ödenen", formatTry(rows.reduce((carry, row) => carry + row.paid, 0)), "Kapatılmış"),
        ],
        chartLabels: rows.slice(0, 5).map((row) => row.counterparty),
        chartValues: scale(rows.slice(0, 5).map((row) => row.open)),
        columns: ["Cari ünvan", "Tahakkuk", "Ödenen", "Kalan borç", "Durum"],
        rows: rows.map((row) => [
          row.counterparty,
          formatTry(row.accrued),
          formatTry(row.paid),
          formatTry(row.open),
          row.open > 0 ? "Açık" : "Kapalı",
        ]),
      };
    }

    case "report-income-expense":
    case "report-profit-loss": {
      const income = finance.byPeriod.reduce((carry, row) => carry + row.income, 0);
      const expense = finance.byPeriod.reduce((carry, row) => carry + row.expense, 0);
      return {
        metrics: [
          statLine("Toplam gelir", formatTry(income), `${finance.byPeriod.length} dönem`),
          statLine("Toplam gider", formatTry(expense), formatPercent(ratio(expense, income))),
          statLine("Net sonuç", formatSignedTry(income - expense), income >= expense ? "Fazla" : "Açık"),
        ],
        chartLabels: monthLabels,
        chartValues: scale(recent.map((row) => row.income - row.expense)),
        columns: ["Dönem", "Gelir", "Gider", "Net sonuç", "Tahsilat"],
        rows: finance.byPeriod
          .slice()
          .reverse()
          .map((row) => [
            formatPeriodTr(row.period),
            formatTry(row.income),
            formatTry(row.expense),
            formatSignedTry(row.income - row.expense),
            formatTry(row.collected),
          ]),
      };
    }

    default:
      return null;
  }
}

/** Anasayfa kartları — canlı veri varsa demo sabitlerin yerine geçer. */
export function liveDashboardStats(snapshot: AccrualSnapshot): [string, string, string, string][] | null {
  if (!snapshot.available) return null;
  const { finance } = snapshot;
  const currentEntries = snapshot.entries.filter((entry) => entry.period === snapshot.currentPeriod);

  return [
    [
      "Tahakkuk Eden Gelir",
      formatTry(finance.accruedIncome),
      `${currentEntries.filter((entry) => entry.direction === "income").length} işlem tahakkuk etti`,
      "green",
    ],
    [
      "Tahakkuk Eden Gider",
      formatTry(finance.accruedExpense),
      `${currentEntries.filter((entry) => entry.direction === "expense").length} işlem tahakkuk etti`,
      "orange",
    ],
    [
      "Tahsil Edilmemiş Alacak",
      formatTry(finance.openReceivable),
      `${formatTry(finance.collected)} kasaya girdi`,
      "red",
    ],
    [
      "Ödenmemiş Gider",
      formatTry(finance.unpaidExpense),
      `${formatCount(finance.overdueCount)} fişin vadesi geçti`,
      "blue",
    ],
  ];
}

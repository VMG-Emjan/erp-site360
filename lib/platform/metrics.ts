/**
 * Platform (admin) metrikleri.
 *
 * ## Bu dosya kasten kiracı sınırını aşar
 *
 * Sistemdeki tek kiracılar-arası okuma buradadır: admin panelinin "kaç
 * müşteri, kaç daire, kim ne kadar borçlu" sorularını yanıtlamak için tüm
 * kiracıların satırlarını toplar. Bu yüzden buradaki fonksiyonlar YALNIZ
 * `withPlatform` / `requirePlatformSession` kapısının arkasından çağrılabilir.
 * Kiracı paneli kodundan buraya import edilirse izolasyon delinir.
 *
 * Toplamlar döner, satırlar değil: admin bir kiracının sakin listesini veya
 * fiş metnini görmez, yalnız sayıları görür. Müşteri verisine gerçekten
 * bakmak gerektiğinde bu ayrı ve kayda geçen bir işlem olmalıdır.
 */

import { and, eq, ne, sql } from "drizzle-orm";

import { ledgerEntries, tenants, units, users } from "@/db/schema";
import type { Db } from "../accrual/service.ts";
import { PLATFORM_SCOPE } from "../tenant/scope.ts";

export type TenantMetric = {
  id: string;
  name: string;
  slug: string;
  status: string;
  plan: string;
  city: string;
  createdAt: string;
  /** Kayıtlı bağımsız bölüm (daire/dükkan) sayısı */
  unitCount: number;
  /** Ayrı blok sayısı — "kaç bina" sorusunun karşılığı */
  blockCount: number;
  userCount: number;
  /** Kiracının KENDİ defteri: sakinlerinden alacağı */
  residentReceivable: number;
  residentCollected: number;
  /** Tahsilat sağlığı: tahsil edilen / tahakkuk eden */
  collectionRate: number;
  lastEntryPeriod: string | null;
};

export type PlatformOverview = {
  tenantCount: number;
  activeTenantCount: number;
  trialTenantCount: number;
  unitTotal: number;
  blockTotal: number;
  userTotal: number;
  residentReceivableTotal: number;
  residentCollectedTotal: number;
  collectionRate: number;
  tenants: TenantMetric[];
};

function ratio(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export async function buildPlatformOverview(db: Db): Promise<PlatformOverview> {
  const tenantRows = await db
    .select()
    .from(tenants)
    .orderBy(tenants.name);

  // Sayımlar kiracı başına gruplanır; N kiracı için N sorgu atmak yerine
  // dört toplu sorgu atılır.
  const unitCounts = await db
    .select({
      siteId: units.siteId,
      unitCount: sql<number>`count(*)`,
      blockCount: sql<number>`count(distinct ${units.block})`,
    })
    .from(units)
    .where(eq(units.active, true))
    .groupBy(units.siteId);

  const userCounts = await db
    .select({ siteId: users.siteId, userCount: sql<number>`count(*)` })
    .from(users)
    .where(ne(users.siteId, PLATFORM_SCOPE))
    .groupBy(users.siteId);

  // `reversed` fişler her yerde olduğu gibi burada da sayılmaz.
  const ledgerTotals = await db
    .select({
      siteId: ledgerEntries.siteId,
      accrued: sql<number>`coalesce(sum(${ledgerEntries.amount}), 0)`,
      collected: sql<number>`coalesce(sum(${ledgerEntries.paidAmount}), 0)`,
      lastPeriod: sql<string | null>`max(${ledgerEntries.period})`,
    })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.direction, "income"), ne(ledgerEntries.status, "reversed")))
    .groupBy(ledgerEntries.siteId);

  const unitBySite = new Map(unitCounts.map((row) => [row.siteId, row]));
  const userBySite = new Map(userCounts.map((row) => [row.siteId, row]));
  const ledgerBySite = new Map(ledgerTotals.map((row) => [row.siteId, row]));

  const metrics: TenantMetric[] = tenantRows.map((tenant) => {
    const unitRow = unitBySite.get(tenant.id);
    const ledgerRow = ledgerBySite.get(tenant.id);
    const accrued = Number(ledgerRow?.accrued ?? 0);
    const collected = Number(ledgerRow?.collected ?? 0);

    return {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      plan: tenant.plan,
      city: tenant.city,
      createdAt: tenant.createdAt,
      unitCount: Number(unitRow?.unitCount ?? 0),
      blockCount: Number(unitRow?.blockCount ?? 0),
      userCount: Number(userBySite.get(tenant.id)?.userCount ?? 0),
      residentReceivable: round(accrued - collected),
      residentCollected: round(collected),
      collectionRate: ratio(collected, accrued),
      lastEntryPeriod: ledgerRow?.lastPeriod ?? null,
    };
  });

  const receivableTotal = round(metrics.reduce((carry, entry) => carry + entry.residentReceivable, 0));
  const collectedTotal = round(metrics.reduce((carry, entry) => carry + entry.residentCollected, 0));

  return {
    tenantCount: metrics.length,
    activeTenantCount: metrics.filter((entry) => entry.status === "active").length,
    trialTenantCount: metrics.filter((entry) => entry.status === "trial").length,
    unitTotal: metrics.reduce((carry, entry) => carry + entry.unitCount, 0),
    blockTotal: metrics.reduce((carry, entry) => carry + entry.blockCount, 0),
    userTotal: metrics.reduce((carry, entry) => carry + entry.userCount, 0),
    residentReceivableTotal: receivableTotal,
    residentCollectedTotal: collectedTotal,
    collectionRate: ratio(collectedTotal, collectedTotal + receivableTotal),
    tenants: metrics,
  };
}

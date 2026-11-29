/**
 * Kiracı daraltması — tek kaynak.
 *
 * D1'de satır düzeyi güvenlik (RLS) yoktur; izolasyon tamamen sorguya eklenen
 * `site_id` koşuluna bağlıdır. Bir `WHERE` unutulursa bir sitenin borcu başka
 * bir siteye görünür. Bu yüzden daraltma elle yazılmaz, buradaki iki yardımcı
 * üzerinden geçer ve `tests/tenant-isolation.test.mjs` kaynak taramasıyla
 * daraltmasız sorgu bırakılmadığını doğrular.
 *
 * İki tür veri vardır:
 *  - Kiracıya ait (mesken, fiş, kural): yalnız `owned` — kendi satırı.
 *  - Paylaşılan referans (TÜFE gibi yayımlanan endeksler): `shared` — kendi
 *    satırları + platformunkiler. Yazma daima kendi `site_id`sine yapılır.
 */

import { eq, inArray, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { PLATFORM_SCOPE } from "@/db/schema";

export { PLATFORM_SCOPE };

/** Bir kiracının kimliği; platform için `PLATFORM_SCOPE`. */
export type SiteId = string;

export function isPlatform(siteId: SiteId): boolean {
  return siteId === PLATFORM_SCOPE;
}

/** Yalnız bu kiracının satırları. */
export function owned(column: SQLiteColumn, siteId: SiteId): SQL<unknown> {
  return eq(column, siteId);
}

/** Bu kiracının satırları + tüm kiracılara açık platform satırları. */
export function shared(column: SQLiteColumn, siteId: SiteId): SQL<unknown> {
  return isPlatform(siteId) ? eq(column, PLATFORM_SCOPE) : inArray(column, [siteId, PLATFORM_SCOPE]);
}

/**
 * Kiracı kimliğini kullanmadan önce doğrular.
 *
 * Boş bir `site_id` ile yapılan sorgu hiçbir satır döndürmez ama boş bir
 * INSERT sahipsiz satır yazar; ikisi de sessiz hatadır. Erken patlaması
 * yeğdir.
 */
export function requireSiteId(siteId: unknown): SiteId {
  if (typeof siteId !== "string" || siteId.trim() === "") {
    throw new Error("Kiracı kimliği (site_id) yok; kiracı bağlamı olmadan veri erişimi yapılamaz.");
  }
  return siteId;
}

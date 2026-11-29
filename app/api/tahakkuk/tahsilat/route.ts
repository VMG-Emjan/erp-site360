import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { markEntriesPaid } from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

/** Açık tahakkuk fişlerini tahsil edilmiş işaretler (finans ekranlarındaki tahsilat). */
export async function POST(request: Request) {
  const payload = (await readJson(request)) as { entryIds?: unknown };
  const entryIds = Array.isArray(payload.entryIds)
    ? payload.entryIds.filter((entry): entry is string => typeof entry === "string" && entry.length > 0).slice(0, 200)
    : [];

  if (entryIds.length === 0) return jsonFail("Tahsil edilecek kayıt seçilmedi.", 422);

  // Fiş kimlikleri istekten gelir ama güncelleme kendi site_id'si ile
  // daraltılır: başka bir sitenin fiş kimliği gönderilse de eşleşmez.
  return withTenant(request, async (db, session) =>
    jsonOk({ updated: await markEntriesPaid(db, session.siteId, entryIds) }),
  );
}

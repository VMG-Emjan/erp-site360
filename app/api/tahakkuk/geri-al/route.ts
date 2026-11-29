import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { reverseRun } from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

/**
 * Çalıştırmayı geri alır.
 *
 * Fişler silinmez, `reversed` işaretlenir — denetim izi korunur. Dönem kilidi
 * kalktığı için aynı dönem düzeltilmiş oran veya tutarla yeniden çalıştırılabilir.
 */
export async function POST(request: Request) {
  const payload = (await readJson(request)) as { runId?: string; reason?: string };
  const runId = typeof payload.runId === "string" ? payload.runId.trim() : "";
  const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";

  if (!runId) return jsonFail("Geri alınacak çalıştırma belirtilmedi.", 422);
  if (reason.length < 3) return jsonFail("Geri alma gerekçesi en az 3 karakter olmalı.", 422);

  return withTenant(request, async (db, session) => {
    const result = await reverseRun(db, session.siteId, runId, reason);
    if (!result.ok) return jsonFail(result.error, 409);

    return jsonOk({
      runId,
      ruleId: result.run.ruleId,
      period: result.run.period,
      entryCount: result.run.entryCount,
    });
  });
}

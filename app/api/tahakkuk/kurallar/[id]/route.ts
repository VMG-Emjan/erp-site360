import { and, eq } from "drizzle-orm";

import { automationPeriodLocks, automationRules, automationRuns, ledgerEntries } from "@/db/schema";
import { validateRule } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { listIndexDefinitions } from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const payload = await readJson(request);

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const [current] = await db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.id, id)))
      .limit(1);
    if (!current) return jsonFail("Kural bulunamadı.", 404);

    const indexes = await listIndexDefinitions(db, siteId);
    // Kısmi güncelleme: gelmeyen alanlar mevcut değerden tamamlanır.
    const merged = { ...current, ...(payload as Record<string, unknown>) };
    const parsed = validateRule(merged, indexes.map((entry) => entry.id));
    if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });

    await db
      .update(automationRules)
      .set({ ...parsed.value, updatedAt: new Date().toISOString() })
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.id, id)));

    return jsonOk({ id });
  });
}

/**
 * Kural silme.
 *
 * Geçmişi olan bir kural varsayılan olarak silinmez; silmek üretilmiş
 * tahakkukları sahipsiz bırakır. `?force=1` verilirse önce o kuralın tüm
 * fişleri `reversed` işaretlenir, kilitleri düşer ve geçmişi silinir.
 */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  const force = new URL(request.url).searchParams.get("force") === "1";

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const [current] = await db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.id, id)))
      .limit(1);
    if (!current) return jsonFail("Kural bulunamadı.", 404);

    const runs = await db
      .select({ id: automationRuns.id })
      .from(automationRuns)
      .where(and(eq(automationRuns.siteId, siteId), eq(automationRuns.ruleId, id)));

    if (runs.length > 0 && !force) {
      return jsonFail(
        `Bu kuralın ${runs.length} çalıştırma kaydı var. Kuralı duraklatabilir veya geçmişiyle birlikte silmeyi onaylayabilirsiniz.`,
        409,
        { runCount: runs.length, requiresForce: true },
      );
    }

    if (force) {
      await db
        .update(ledgerEntries)
        .set({ status: "reversed" })
        .where(and(eq(ledgerEntries.siteId, siteId), eq(ledgerEntries.ruleId, id)));
      await db
        .delete(automationPeriodLocks)
        .where(and(eq(automationPeriodLocks.siteId, siteId), eq(automationPeriodLocks.ruleId, id)));
      await db
        .delete(automationRuns)
        .where(and(eq(automationRuns.siteId, siteId), eq(automationRuns.ruleId, id)));
    }

    await db
      .delete(automationRules)
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.id, id)));
    return jsonOk({ id, reversedRuns: force ? runs.length : 0 });
  });
}

import { and, eq } from "drizzle-orm";

import { automationRules } from "@/db/schema";
import { validatePeriods, validateRule } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { listIndexDefinitions, previewRule, toRuleInput } from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

/**
 * Kuru çalıştırma. Hiçbir şey yazmaz.
 *
 * Sihirbazın 4. adımı ve "önizle" düğmesi buraya bağlanır: kaydedilmemiş bir
 * taslak da, kayıtlı bir kural da aynı uçtan hesaplanır. Kullanıcı üretilecek
 * fişleri görmeden hiçbir dönem yazılmaz.
 */
export async function POST(request: Request) {
  const payload = (await readJson(request)) as Record<string, unknown>;
  const periods = validatePeriods(payload.periods);

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const indexes = await listIndexDefinitions(db, siteId);
    const ruleId = typeof payload.ruleId === "string" ? payload.ruleId : "";

    let ruleInput;
    if (ruleId) {
      const [row] = await db
        .select()
        .from(automationRules)
        .where(and(eq(automationRules.siteId, siteId), eq(automationRules.id, ruleId)))
        .limit(1);
      if (!row) return jsonFail("Kural bulunamadı.", 404);
      // Kayıtlı kuralın üstüne taslak alanlar geldiyse onlarla önizlenir.
      const merged = { ...row, ...(payload.rule as Record<string, unknown> | undefined) };
      const parsed = validateRule(merged, indexes.map((entry) => entry.id));
      if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });
      ruleInput = { ...toRuleInput(row), ...parsed.value, id: row.id };
    } else {
      const parsed = validateRule(payload.rule ?? payload, indexes.map((entry) => entry.id));
      if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });
      ruleInput = { ...parsed.value, id: "" };
    }

    const plans = await previewRule(db, siteId, ruleInput, new Date(), { periods });

    return jsonOk({
      plans,
      periodCount: plans.length,
      entryCount: plans.reduce((carry, plan) => carry + plan.entries.length, 0),
      grandTotal: plans.reduce((carry, plan) => carry + plan.totalAmount, 0),
    });
  });
}

import { and, eq } from "drizzle-orm";

import { automationRules } from "@/db/schema";
import { validatePeriods } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { duePeriods, planRun } from "@/lib/accrual/engine";
import {
  completedPeriods,
  executeRun,
  listIndexDefinitions,
  listIndexRates,
  listUnits,
  runAllDue,
  toRuleInput,
  toUnitInput,
} from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

/**
 * Elle çalıştırma.
 *
 * `ruleId` verilmezse bekleyen tüm kurallar işlenir. Belirli dönemler
 * istenirse yalnız onlar denenir; zaten kilitli dönem "atlandı" olarak döner,
 * mükerrer fiş üretilmez.
 *
 * Kapsam oturumdan gelir: bir kiracı başka kiracının kuralını `ruleId`
 * göndererek çalıştıramaz — kural sorgusu kendi `site_id`si ile daraltılır.
 */
export async function POST(request: Request) {
  const payload = (await readJson(request)) as Record<string, unknown>;
  const ruleId = typeof payload.ruleId === "string" ? payload.ruleId.trim() : "";
  const periods = validatePeriods(payload.periods);
  const now = new Date();

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;

    if (!ruleId) {
      const outcomes = await runAllDue(db, siteId, now, "manual");
      return jsonOk({ outcomes, ranAll: true });
    }

    const [row] = await db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.id, ruleId)))
      .limit(1);
    if (!row) return jsonFail("Kural bulunamadı.", 404);

    const rule = toRuleInput(row);
    const [unitRows, rateRows, indexRows, completed] = await Promise.all([
      listUnits(db, siteId),
      listIndexRates(db, siteId),
      listIndexDefinitions(db, siteId),
      completedPeriods(db, siteId, ruleId),
    ]);

    const unitInputs = unitRows.map(toUnitInput);
    const rates = rateRows.map((entry) => ({ indexId: entry.indexId, period: entry.period, rate: entry.rate }));
    const expectMonthlyRates =
      rule.rateMode === "index" &&
      indexRows.find((entry) => entry.id === rule.indexId)?.kind === "published";

    const targets = periods.length > 0 ? periods : duePeriods(rule, now, completed);

    if (targets.length === 0) {
      return jsonOk({ outcomes: [], ranAll: false, message: "Bekleyen dönem yok." });
    }

    const outcomes = [];
    for (const period of targets) {
      const plan = planRun(rule, unitInputs, rates, period, { expectMonthlyRates });
      outcomes.push(await executeRun(db, siteId, plan, "manual"));
    }

    return jsonOk({ outcomes, ranAll: false });
  });
}

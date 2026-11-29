import { and, eq } from "drizzle-orm";

import { automationRules, indexDefinitions, indexRates } from "@/db/schema";
import { validateRate } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { applyRounding, cumulativeRate } from "@/lib/accrual/engine";
import { completedPeriods, listIndexRates, newId, toRuleInput, type Db } from "@/lib/accrual/service";
import { PLATFORM_SCOPE } from "@/lib/tenant/scope";
import { comparePeriods, periodOf } from "@/lib/period";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const SHARED_INDEX_MESSAGE =
  "Bu endeks tüm sitelerde ortak kullanılan yayımlanan bir endekstir; oranını yalnız platform yöneticisi girebilir.";

/**
 * Oran değişikliğinin etkisi.
 *
 * Bir oran satırı değişince bağlı kuralların GELECEK tahakkukları otomatik
 * güncellenir; ancak zaten yazılmış dönemler olduğu gibi kalır. Kullanıcının
 * bunu görmesi gerekir, yoksa "oranı düzelttim ama geçmiş ay değişmedi"
 * sürprizi yaşanır. Burada iki bilgi birden dönülür: yeni güncel tutar ve
 * yeniden çalıştırılması gereken (bayat) dönem sayısı.
 *
 * Etki yalnız çağıran kiracının kuralları için hesaplanır; bir kiracıya başka
 * bir sitenin kural adları gösterilmez.
 */
async function impactOfRate(db: Db, siteId: string, indexId: string, period: string) {
  const [rules, rateRows] = await Promise.all([
    db
      .select()
      .from(automationRules)
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.indexId, indexId))),
    listIndexRates(db, siteId),
  ]);

  const [definition] = await db
    .select()
    .from(indexDefinitions)
    .where(eq(indexDefinitions.id, indexId))
    .limit(1);

  const rates = rateRows.map((row) => ({ indexId: row.indexId, period: row.period, rate: row.rate }));
  const currentPeriod = periodOf(new Date());

  return Promise.all(
    rules.map(async (row) => {
      const input = toRuleInput(row);
      const done = await completedPeriods(db, siteId, row.id);
      const stalePeriods = done.filter((entry) => comparePeriods(entry, period) >= 0).sort();
      const { rate } = cumulativeRate(input, rates, currentPeriod, {
        expectMonthlyRates: definition?.kind === "published",
      });

      return {
        ruleId: row.id,
        ruleName: row.name,
        newRate: rate,
        newAmount: applyRounding(row.baseAmount * (1 + rate / 100), input.rounding),
        stalePeriods,
      };
    }),
  );
}

/** Endeksin bu kiracı tarafından yazılabilir olduğunu doğrular. */
async function writableIndex(db: Db, siteId: string, id: string) {
  const [definition] = await db.select().from(indexDefinitions).where(eq(indexDefinitions.id, id)).limit(1);
  if (!definition) return { ok: false as const, response: jsonFail("Endeks bulunamadı.", 404) };
  if (definition.siteId === PLATFORM_SCOPE) {
    return { ok: false as const, response: jsonFail(SHARED_INDEX_MESSAGE, 403) };
  }
  if (definition.siteId !== siteId) {
    return { ok: false as const, response: jsonFail("Endeks bulunamadı.", 404) };
  }
  return { ok: true as const, definition };
}

/** Dönem oranını ekler veya günceller (upsert). */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const parsed = validateRate(await readJson(request));
  if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const guard = await writableIndex(db, siteId, id);
    if (!guard.ok) return guard.response;

    const timestamp = new Date().toISOString();
    const [existing] = await db
      .select({ id: indexRates.id })
      .from(indexRates)
      .where(and(eq(indexRates.indexId, id), eq(indexRates.period, parsed.value.period)))
      .limit(1);

    if (existing) {
      await db
        .update(indexRates)
        .set({ ...parsed.value, updatedAt: timestamp })
        .where(and(eq(indexRates.siteId, siteId), eq(indexRates.id, existing.id)));
    } else {
      await db.insert(indexRates).values({
        id: newId("rate"),
        siteId,
        indexId: id,
        ...parsed.value,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }

    return jsonOk({
      period: parsed.value.period,
      updated: Boolean(existing),
      impact: await impactOfRate(db, siteId, id, parsed.value.period),
    });
  });
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  const payload = (await readJson(request)) as { period?: string };
  const period = typeof payload.period === "string" ? payload.period.trim() : "";
  if (!period) return jsonFail("Silinecek dönem belirtilmedi.", 422);

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const guard = await writableIndex(db, siteId, id);
    if (!guard.ok) return guard.response;

    const impact = await impactOfRate(db, siteId, id, period);
    await db
      .delete(indexRates)
      .where(and(eq(indexRates.siteId, siteId), eq(indexRates.indexId, id), eq(indexRates.period, period)));
    return jsonOk({ period, impact: await impactOfRate(db, siteId, id, period), previousImpact: impact });
  });
}

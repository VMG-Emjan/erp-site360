import { and, eq, ne } from "drizzle-orm";

import { automationRules, indexDefinitions, indexRates } from "@/db/schema";
import { validateIndex } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { PLATFORM_SCOPE } from "@/lib/tenant/scope";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const SHARED_INDEX_MESSAGE =
  "Bu endeks tüm sitelerde ortak kullanılan yayımlanan bir endekstir; yalnız platform yöneticisi düzenleyebilir.";

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const parsed = validateIndex(await readJson(request));
  if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const [current] = await db.select().from(indexDefinitions).where(eq(indexDefinitions.id, id)).limit(1);
    if (!current) return jsonFail("Endeks bulunamadı.", 404);

    // Paylaşılan endeks okunabilir ama yazılamaz: bir kiracının TÜFE oranını
    // değiştirmesi tüm kiracıların tahakkukunu bozardı.
    if (current.siteId === PLATFORM_SCOPE) return jsonFail(SHARED_INDEX_MESSAGE, 403);
    if (current.siteId !== siteId) return jsonFail("Endeks bulunamadı.", 404);

    const clash = await db
      .select({ id: indexDefinitions.id })
      .from(indexDefinitions)
      .where(
        and(
          eq(indexDefinitions.siteId, siteId),
          eq(indexDefinitions.code, parsed.value.code),
          ne(indexDefinitions.id, id),
        ),
      )
      .limit(1);
    if (clash.length > 0) return jsonFail(`"${parsed.value.code}" kodu başka bir endekste kullanılıyor.`, 409);

    await db
      .update(indexDefinitions)
      .set({ ...parsed.value, updatedAt: new Date().toISOString() })
      .where(and(eq(indexDefinitions.siteId, siteId), eq(indexDefinitions.id, id)));

    return jsonOk({ id });
  });
}

/**
 * Endeks silme.
 *
 * Bağlı kural varsa reddedilir: sessizce silmek, o kuralların artış oranını
 * fark ettirmeden %0'a düşürür ve gelecekteki tahakkukları yanlış hesaplar.
 */
export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;

  return withTenant(request, async (db, session) => {
    const siteId = session.siteId;
    const [current] = await db.select().from(indexDefinitions).where(eq(indexDefinitions.id, id)).limit(1);
    if (!current) return jsonFail("Endeks bulunamadı.", 404);
    if (current.siteId === PLATFORM_SCOPE) return jsonFail(SHARED_INDEX_MESSAGE, 403);
    if (current.siteId !== siteId) return jsonFail("Endeks bulunamadı.", 404);

    const linked = await db
      .select({ id: automationRules.id, name: automationRules.name })
      .from(automationRules)
      .where(and(eq(automationRules.siteId, siteId), eq(automationRules.indexId, id)));

    if (linked.length > 0) {
      return jsonFail(
        `Bu endekse bağlı ${linked.length} kural var (${linked.map((rule) => rule.name).join(", ")}). Önce kuralların oran kaynağını değiştirin.`,
        409,
        { linkedRules: linked },
      );
    }

    await db.delete(indexRates).where(and(eq(indexRates.siteId, siteId), eq(indexRates.indexId, id)));
    await db.delete(indexDefinitions).where(and(eq(indexDefinitions.siteId, siteId), eq(indexDefinitions.id, id)));

    return jsonOk({ id });
  });
}

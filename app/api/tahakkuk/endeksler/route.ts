import { and, eq } from "drizzle-orm";

import { indexDefinitions } from "@/db/schema";
import { validateIndex } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { listIndexDefinitions, newId } from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withTenant(request, async (db, session) =>
    jsonOk({ indexes: await listIndexDefinitions(db, session.siteId) }),
  );
}

/**
 * Yeni artış endeksi tanımı. Oranlar ayrı uçtan girilir.
 *
 * Endeks daima oturumun kiracısına yazılır. Platform kapsamındaki yayımlanan
 * endeksleri (TÜFE) yalnız platform yöneticisi yönetir; kiracı kendi sabit
 * endeksini tanımlar.
 */
export async function POST(request: Request) {
  const parsed = validateIndex(await readJson(request));
  if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });

  return withTenant(request, async (db, session) => {
    const existing = await db
      .select({ id: indexDefinitions.id })
      .from(indexDefinitions)
      .where(and(eq(indexDefinitions.siteId, session.siteId), eq(indexDefinitions.code, parsed.value.code)))
      .limit(1);

    if (existing.length > 0) return jsonFail(`"${parsed.value.code}" kodlu endeks zaten var.`, 409);

    const timestamp = new Date().toISOString();
    const id = newId("idx");
    await db.insert(indexDefinitions).values({
      id,
      siteId: session.siteId,
      ...parsed.value,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    return jsonOk({ id }, 201);
  });
}

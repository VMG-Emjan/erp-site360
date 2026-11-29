import { automationRules } from "@/db/schema";
import { validateRule } from "@/lib/accrual/dto";
import { jsonFail, jsonOk, readJson, withTenant } from "@/lib/accrual/http";
import { listIndexDefinitions, listRules, newId } from "@/lib/accrual/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withTenant(request, async (db, session) => jsonOk({ rules: await listRules(db, session.siteId) }));
}

export async function POST(request: Request) {
  const payload = await readJson(request);

  return withTenant(request, async (db, session) => {
    // Yalnız kendi görebildiği endeksler (kendi tanımları + platformunkiler)
    // geçerli bir oran kaynağıdır; başka kiracının endeks id'si reddedilir.
    const indexes = await listIndexDefinitions(db, session.siteId);
    const parsed = validateRule(payload, indexes.map((entry) => entry.id));
    if (!parsed.ok) return jsonFail(parsed.errors.join(" "), 422, { errors: parsed.errors });

    const timestamp = new Date().toISOString();
    const id = newId("rule");
    await db.insert(automationRules).values({
      id,
      siteId: session.siteId,
      ...parsed.value,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    return jsonOk({ id }, 201);
  });
}

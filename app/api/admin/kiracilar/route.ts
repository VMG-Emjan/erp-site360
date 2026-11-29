import { eq } from "drizzle-orm";

import { tenants, users } from "@/db/schema";
import { jsonFail, jsonOk, readJson, withPlatform } from "@/lib/accrual/http";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { newId } from "@/lib/accrual/service";
import { buildPlatformOverview } from "@/lib/platform/metrics";

export const dynamic = "force-dynamic";

/** Slug URL'de görünür; öngörülebilir ve tek biçimli olmalı. */
function slugify(value: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", İ: "i" };
  return value
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşüİ]/g, (char) => map[char] ?? char)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export async function GET(request: Request) {
  return withPlatform(request, async (db) => jsonOk({ overview: await buildPlatformOverview(db) }));
}

/**
 * Yeni müşteri açar: kiracı kaydı + ilk site yöneticisi.
 *
 * İkisi birlikte oluşturulur; yöneticisiz kiracı kimsenin giremediği ölü bir
 * kayıt olurdu. Kiracının demo verisi ilk girişte `ensureSeed` ile kurulur,
 * burada değil — böylece gerçek müşteriye geçerken tek yapılacak şey seed'i
 * atlamaktır.
 */
export async function POST(request: Request) {
  const payload = (await readJson(request)) as Record<string, unknown>;
  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  const city = typeof payload.city === "string" ? payload.city.trim() : "";
  const plan = typeof payload.plan === "string" ? payload.plan.trim() : "starter";
  const contactName = typeof payload.contactName === "string" ? payload.contactName.trim() : "";
  const contactPhone = typeof payload.contactPhone === "string" ? payload.contactPhone.trim() : "";
  const adminEmail =
    typeof payload.adminEmail === "string" ? payload.adminEmail.trim().toLocaleLowerCase("tr") : "";
  const adminPassword = typeof payload.adminPassword === "string" ? payload.adminPassword : "";
  const adminName = typeof payload.adminName === "string" ? payload.adminName.trim() : "";

  if (name.length < 3) return jsonFail("Site adı en az 3 karakter olmalı.", 422);
  if (!adminEmail.includes("@")) return jsonFail("Yönetici için geçerli bir e-posta gerekli.", 422);
  const problem = passwordProblem(adminPassword);
  if (problem) return jsonFail(problem, 422);

  const slug = slugify(typeof payload.slug === "string" && payload.slug ? payload.slug : name);
  if (!slug) return jsonFail("Site adından geçerli bir kısa ad üretilemedi.", 422);

  return withPlatform(request, async (db) => {
    const slugClash = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, slug)).limit(1);
    if (slugClash.length > 0) return jsonFail(`"${slug}" kısa adı zaten kullanılıyor.`, 409);

    const emailClash = await db.select({ id: users.id }).from(users).where(eq(users.email, adminEmail)).limit(1);
    if (emailClash.length > 0) return jsonFail("Bu e-posta zaten kayıtlı.", 409);

    const timestamp = new Date().toISOString();
    const tenantId = newId("tnt");
    const record = await hashPassword(adminPassword);

    await db.batch([
      db.insert(tenants).values({
        id: tenantId,
        name,
        slug,
        status: "trial",
        plan,
        contactName,
        contactEmail: adminEmail,
        contactPhone,
        city,
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
      db.insert(users).values({
        id: newId("usr"),
        siteId: tenantId,
        email: adminEmail,
        displayName: adminName || contactName || adminEmail,
        role: "tenant_admin",
        passwordHash: record.hash,
        passwordSalt: record.salt,
        passwordIterations: record.iterations,
        status: "active",
        createdAt: timestamp,
        updatedAt: timestamp,
      }),
    ]);

    return jsonOk({ id: tenantId, slug, adminEmail }, 201);
  });
}

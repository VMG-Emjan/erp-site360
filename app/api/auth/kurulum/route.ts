import { eq } from "drizzle-orm";

import { users } from "@/db/schema";
import { readRuntimeEnv } from "@/lib/accrual/env";
import { jsonFail, jsonOk, readJson, withDb } from "@/lib/accrual/http";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { newId } from "@/lib/accrual/service";
import { PLATFORM_SCOPE } from "@/lib/tenant/scope";

export const dynamic = "force-dynamic";

const SECRET_ENV_KEY = "ADMIN_BOOTSTRAP_SECRET";

/** Uzunluk ve içerik farkını aynı sürede tüketen karşılaştırma. */
function safeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
}

/**
 * İlk platform yöneticisini oluşturur.
 *
 * Üç kapı birden: gizli anahtar tanımlı değilse uç kapalıdır (fail-closed),
 * anahtar yalnız istek başlığında taşınır (sorgu dizeleri erişim günlüklerine
 * düşer) ve ortada zaten bir platform yöneticisi varsa uç kalıcı olarak
 * kapanır. Böylece anahtar sonradan sızsa bile ikinci bir yönetici açılamaz.
 */
export async function POST(request: Request) {
  const expected = await readRuntimeEnv(SECRET_ENV_KEY);
  if (!expected) {
    return jsonFail(
      `Kurulum kapalı: ${SECRET_ENV_KEY} ortam değişkeni tanımlı değil.`,
      503,
    );
  }

  const presented = request.headers.get("x-kurulum-secret") ?? "";
  if (!presented || !safeEqual(presented, expected)) {
    return jsonFail("Yetkisiz kurulum isteği.", 401);
  }

  const payload = (await readJson(request)) as Record<string, unknown>;
  const email = typeof payload.email === "string" ? payload.email.trim().toLocaleLowerCase("tr") : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  const displayName = typeof payload.displayName === "string" ? payload.displayName.trim() : "";

  if (!email.includes("@")) return jsonFail("Geçerli bir e-posta gerekli.", 422);
  const problem = passwordProblem(password);
  if (problem) return jsonFail(problem, 422);

  return withDb(async (db) => {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.siteId, PLATFORM_SCOPE))
      .limit(1);

    if (existing.length > 0) {
      return jsonFail("Platform yöneticisi zaten tanımlı; bu uç kapandı.", 409);
    }

    const clash = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (clash.length > 0) return jsonFail("Bu e-posta zaten kayıtlı.", 409);

    const record = await hashPassword(password);
    const timestamp = new Date().toISOString();
    const id = newId("usr");

    await db.insert(users).values({
      id,
      siteId: PLATFORM_SCOPE,
      email,
      displayName: displayName || email,
      role: "platform_admin",
      passwordHash: record.hash,
      passwordSalt: record.salt,
      passwordIterations: record.iterations,
      status: "active",
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    return jsonOk({ id, email }, 201);
  });
}

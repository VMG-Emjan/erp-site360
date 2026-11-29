import { eq } from "drizzle-orm";

import { users } from "@/db/schema";
import { jsonFail, jsonOk, readJson, withDb } from "@/lib/accrual/http";
import { verifyPassword } from "@/lib/auth/password";
import { createSession, purgeExpiredSessions, sessionCookie } from "@/lib/auth/session";
import { PLATFORM_SCOPE } from "@/lib/tenant/scope";

export const dynamic = "force-dynamic";

/**
 * Kimlik hatalarında tek mesaj kullanılır.
 *
 * "Böyle bir kullanıcı yok" ile "parola yanlış" ayrı ayrı söylenirse giriş
 * ekranı bir kullanıcı listeleme aracına dönüşür: saldırgan hangi e-postaların
 * kayıtlı olduğunu tek tek öğrenebilir.
 */
const GENERIC_ERROR = "E-posta veya parola hatalı.";

export async function POST(request: Request) {
  const payload = (await readJson(request)) as { email?: unknown; password?: unknown };
  const email = typeof payload.email === "string" ? payload.email.trim().toLocaleLowerCase("tr") : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  if (!email || !password) return jsonFail("E-posta ve parola gerekli.", 422);

  return withDb(async (db) => {
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    // Kullanıcı yoksa da parola doğrulaması kadar süre harcanır; aksi halde
    // yanıt süresi e-postanın kayıtlı olup olmadığını sızdırır.
    const record = user
      ? { hash: user.passwordHash, salt: user.passwordSalt, iterations: user.passwordIterations }
      : { hash: "", salt: "", iterations: 210_000 };

    const valid = await verifyPassword(password, record);
    if (!user || !valid) return jsonFail(GENERIC_ERROR, 401);
    if (user.status !== "active") return jsonFail("Bu hesap devre dışı bırakılmış.", 403);

    await purgeExpiredSessions(db);
    const { token, expiresAt } = await createSession(db, user);
    await db.update(users).set({ lastLoginAt: new Date().toISOString() }).where(eq(users.id, user.id));

    const target = user.siteId === PLATFORM_SCOPE ? "/admin" : "/";
    const response = jsonOk({ redirect: target, role: user.role });
    response.headers.append("set-cookie", sessionCookie(token, expiresAt));
    return response;
  });
}

/**
 * Sunucu bileşenleri için oturum kapısı.
 *
 * Rota işleyicileri `Request` üzerinden çerez okur (`lib/accrual/http.ts`);
 * sunucu bileşenleri ise `next/headers` kullanır. İkisi de aynı
 * `readSession` çekirdeğine bağlanır, böylece yetki kararı tek yerde kalır.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { getDb } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { PLATFORM_SCOPE } from "../tenant/scope.ts";
import { readSession, SESSION_COOKIE, type SessionContext } from "./session.ts";

export const LOGIN_PATH = "/giris";

/** Oturum yoksa veya D1 yoksa `null`; ekran çökmez. */
export async function currentSession(): Promise<SessionContext | null> {
  let token: string | undefined;
  try {
    token = (await cookies()).get(SESSION_COOKIE)?.value;
  } catch {
    return null;
  }
  if (!token) return null;

  try {
    const db = await getDb();
    await ensureSchema(db);
    return await readSession(db, token);
  } catch {
    return null;
  }
}

export function isPlatformAdmin(session: SessionContext | null): boolean {
  return session?.siteId === PLATFORM_SCOPE && session.role === "platform_admin";
}

export function loginPathWithReturn(returnTo: string): string {
  const safe = returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/";
  return `${LOGIN_PATH}?devam=${encodeURIComponent(safe)}`;
}

/** Oturum şart; yoksa giriş ekranına gönderir. */
export async function requireSession(returnTo: string): Promise<SessionContext> {
  const session = await currentSession();
  if (!session) redirect(loginPathWithReturn(returnTo));
  return session;
}

/**
 * Kiracı paneli şart.
 *
 * Platform yöneticisinin kiracı paneline düşmesi kapsam karışıklığı yaratır
 * (hangi sitenin verisi?), bu yüzden `/admin`'e yönlendirilir.
 */
export async function requireTenantSession(returnTo: string): Promise<SessionContext> {
  const session = await requireSession(returnTo);
  if (session.siteId === PLATFORM_SCOPE) redirect("/admin");
  return session;
}

/** Platform yöneticisi şart; kiracı kullanıcısı kendi paneline döner. */
export async function requirePlatformSession(returnTo: string): Promise<SessionContext> {
  const session = await requireSession(returnTo);
  if (!isPlatformAdmin(session)) redirect("/");
  return session;
}

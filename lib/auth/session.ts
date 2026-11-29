/**
 * Oturum — çerez jetonu ve D1 kaydı.
 *
 * Çerezde ham rastgele jeton taşınır; veritabanına yalnız onun SHA-256 özeti
 * yazılır. Veritabanı sızsa bile özetten jeton geri üretilemeyeceği için
 * oturumlar çalınamaz. Kapsam (site_id) ve rol oturum satırından okunur,
 * çerezden değil: kullanıcı çerezi düzenleyerek kiracı değiştiremez.
 */

import { and, eq, lt } from "drizzle-orm";

import { sessions, users } from "@/db/schema";
import type { Db } from "../accrual/service.ts";

export const SESSION_COOKIE = "s360_session";
const SESSION_DAYS = 7;

export type SessionContext = {
  userId: string;
  siteId: string;
  role: string;
  email: string;
  displayName: string;
};

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function tokenDigest(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Yeni oturum açar; dönen jeton yalnız çereze yazılmak içindir. */
export async function createSession(
  db: Db,
  user: { id: string; siteId: string; role: string },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(sessions).values({
    id: await tokenDigest(token),
    userId: user.id,
    siteId: user.siteId,
    role: user.role,
    expiresAt: expiresAt.toISOString(),
    createdAt: new Date().toISOString(),
  });

  return { token, expiresAt };
}

/**
 * Jetonu bağlama çevirir.
 *
 * Süresi geçmiş oturum satırı silinir ve `null` döner; ayrıca kullanıcı
 * pasifleştirilmişse oturum geçersizdir — hesap kapatıldığında açık oturumun
 * çalışmaya devam etmesi engellenir.
 */
export async function readSession(db: Db, token: string | undefined): Promise<SessionContext | null> {
  if (!token) return null;

  const id = await tokenDigest(token);
  const [row] = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      userId: users.id,
      siteId: users.siteId,
      role: users.role,
      email: users.email,
      displayName: users.displayName,
      status: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .limit(1);

  if (!row) return null;

  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    await db.delete(sessions).where(eq(sessions.id, row.sessionId));
    return null;
  }

  if (row.status !== "active") return null;

  return {
    userId: row.userId,
    // Kapsam kullanıcı satırından okunur: rol veya kiracı değiştiğinde açık
    // oturumun eski kopyası değil güncel gerçek geçerlidir.
    siteId: row.siteId,
    role: row.role,
    email: row.email,
    displayName: row.displayName,
  };
}

export async function destroySession(db: Db, token: string | undefined) {
  if (!token) return;
  await db.delete(sessions).where(eq(sessions.id, await tokenDigest(token)));
}

/** Süresi geçmiş satırları temizler; girişte ucuza çağrılır. */
export async function purgeExpiredSessions(db: Db) {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date().toISOString()));
}

export async function destroyUserSessions(db: Db, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Kullanıcının belirli bir kiracıdaki oturumlarını kapatır (rol değişimi). */
export async function destroyUserSessionsInSite(db: Db, userId: string, siteId: string) {
  await db.delete(sessions).where(and(eq(sessions.userId, userId), eq(sessions.siteId, siteId)));
}

export function sessionCookie(token: string, expiresAt: Date): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Secure",
    `Expires=${expiresAt.toUTCString()}`,
  ];
  return parts.join("; ");
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0`;
}

/** Ham `Cookie` başlığından tek çerezi çeker (rota katmanı için). */
export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

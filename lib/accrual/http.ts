/** Rota yardımcıları: tek biçimli JSON yanıtı ve anlaşılır D1 hata mesajı. */

import { getDb } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { readCookie, readSession, SESSION_COOKIE, type SessionContext } from "../auth/session.ts";
import { PLATFORM_SCOPE } from "../tenant/scope.ts";
import type { Db } from "./service.ts";

export function jsonOk(data: Record<string, unknown>, status = 200) {
  return Response.json({ ok: true, ...data }, { status });
}

export function jsonFail(error: string, status = 400, extra: Record<string, unknown> = {}) {
  return Response.json({ ok: false, error, ...extra }, { status });
}

/** Hata zincirini düzleştirir; Drizzle asıl D1 hatasını `cause` içine gömer. */
function errorChain(error: unknown): string[] {
  const parts: string[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
    } else {
      parts.push(String(current));
      break;
    }
  }

  return parts.filter(Boolean);
}

export function describeDbError(error: unknown): string {
  const chain = errorChain(error);
  const combined = chain.join("\n");
  const message = chain[0] ?? "Bilinmeyen veritabanı hatası.";
  const cause = chain.slice(1).join(" · ");

  if (combined.includes("binding `DB` is unavailable")) {
    return "D1 bağlantısı yok. .openai/hosting.json içinde d1 alanı \"DB\" olmalı ve platform gerçek bağlantıyı enjekte etmeli.";
  }
  if (combined.includes("Cloudflare çalışma zamanı bulunamadı")) {
    return "Cloudflare çalışma zamanı yok; bu ortamda veritabanı okunamaz. Ekranlar demo veriyle çalışır.";
  }
  if (combined.includes("no such table")) {
    return "Tahakkuk tabloları henüz oluşmamış. `npm run db:generate` ile üretilen migration'ın veritabanına uygulanması gerekiyor.";
  }
  if (combined.includes("internal error")) {
    // Miniflare bu hatayı sqlite dosyasını açamadığında verir. Windows'ta en sık
    // sebebi, proje yolunun 260 karakterlik yol sınırını aşması ve .wrangler
    // altındaki veritabanı dosyasının oluşturulamamasıdır.
    return `D1 yerel veritabanı açılamadı (${cause || message}). Windows'ta proje yolu çok uzunsa .wrangler altındaki sqlite dosyası oluşturulamaz; projeyi kısa bir klasöre taşıyıp yeniden deneyin.`;
  }

  return cause ? `${message} · ${cause}` : message;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

/** Rota gövdesini D1 hatalarına karşı sarar; binding yoksa 503 döner. */
export async function withDb(handler: (db: Db) => Promise<Response>): Promise<Response> {
  let db: Db;
  try {
    db = await getDb();
  } catch (error) {
    return jsonFail(describeDbError(error), 503);
  }

  try {
    await ensureSchema(db);
    return await handler(db);
  } catch (error) {
    return jsonFail(describeDbError(error), 500);
  }
}

/**
 * Oturumlu rota gövdesi.
 *
 * Kiracı kimliği daima oturum satırından gelir; istek gövdesinden veya
 * sorgu dizesinden ASLA okunmaz. Aksi halde herhangi bir oturum sahibi
 * `siteId` göndererek başka bir sitenin verisini okuyabilirdi.
 */
export async function withSession(
  request: Request,
  handler: (db: Db, session: SessionContext) => Promise<Response>,
): Promise<Response> {
  return withDb(async (db) => {
    const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
    const session = await readSession(db, token);
    if (!session) return jsonFail("Oturum gerekli.", 401);
    return handler(db, session);
  });
}

/** Kiracı paneli uçları — platform yöneticisinin kiracı verisi yazması engellenir. */
export async function withTenant(
  request: Request,
  handler: (db: Db, session: SessionContext) => Promise<Response>,
): Promise<Response> {
  return withSession(request, async (db, session) => {
    if (session.siteId === PLATFORM_SCOPE) {
      return jsonFail("Bu uç kiracı oturumu ister; platform yöneticisi kiracı verisi yazamaz.", 403);
    }
    return handler(db, session);
  });
}

/** Platform (admin) uçları. */
export async function withPlatform(
  request: Request,
  handler: (db: Db, session: SessionContext) => Promise<Response>,
): Promise<Response> {
  return withSession(request, async (db, session) => {
    if (session.siteId !== PLATFORM_SCOPE || session.role !== "platform_admin") {
      return jsonFail("Bu uç platform yöneticisi ister.", 403);
    }
    return handler(db, session);
  });
}

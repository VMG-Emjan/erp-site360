import { getDb } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { clearedSessionCookie, destroySession, readCookie, SESSION_COOKIE } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * Çıkış.
 *
 * Oturum satırı silinir — çerezi temizlemek tek başına yetmez, çalınmış bir
 * jeton hâlâ geçerli kalırdı. Silme başarısız olsa bile çerez her durumda
 * temizlenir ve kullanıcı giriş ekranına döner.
 */
export async function POST(request: Request) {
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);

  try {
    const db = await getDb();
    await ensureSchema(db);
    await destroySession(db, token);
  } catch {
    // Veritabanı yoksa bile çıkış tamamlanmış sayılır.
  }

  return new Response(null, {
    status: 303,
    headers: { location: "/giris", "set-cookie": clearedSessionCookie() },
  });
}

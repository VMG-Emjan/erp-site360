import { getDb } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { buildSnapshot, emptySnapshot } from "@/lib/accrual/snapshot";
import { readCookie, readSession, SESSION_COOKIE } from "@/lib/auth/session";
import { PLATFORM_SCOPE } from "@/lib/tenant/scope";

export const dynamic = "force-dynamic";

/**
 * İstemcinin her mutasyondan sonra çektiği tam durum.
 *
 * Kapsam oturumdan okunur. Oturum yoksa hata değil boş anlık görüntü döner:
 * ekranlar demo veriye düşer ve rozet sebebi yazar — bu, D1 yokken de geçerli
 * olan davranışın aynısıdır.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);

  let siteId = "";
  try {
    const db = await getDb();
    await ensureSchema(db);
    const session = await readSession(db, readCookie(request.headers.get("cookie"), SESSION_COOKIE));
    if (session && session.siteId !== PLATFORM_SCOPE) siteId = session.siteId;
  } catch {
    siteId = "";
  }

  if (!siteId) {
    const snapshot = emptySnapshot("Oturum açık değil; canlı veri için giriş yapın.");
    return Response.json({ ok: false, snapshot }, { status: 200 });
  }

  const snapshot = await buildSnapshot(siteId, { runCatchUp: url.searchParams.get("telafi") !== "0" });
  return Response.json({ ok: snapshot.available, snapshot });
}

/**
 * Oturumu ekranın gösterebileceği bilgiye çevirir.
 *
 * Kiracı adı `tenants` tablosundan okunur; oturum satırına kopyalanmaz.
 * Kopyalansaydı ad değiştiğinde açık oturumlar eski adı göstermeye devam
 * ederdi.
 */

import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { tenants } from "@/db/schema";
import type { SessionContext } from "../auth/session.ts";
import { PLATFORM_SCOPE } from "./scope.ts";

export type Viewer = { displayName: string; email: string; tenantName: string; role: string };

export async function viewerFor(session: SessionContext): Promise<Viewer> {
  const fallback: Viewer = {
    displayName: session.displayName || session.email,
    email: session.email,
    tenantName: session.siteId === PLATFORM_SCOPE ? "Site360 Platform" : "Site360",
    role: session.role,
  };

  if (session.siteId === PLATFORM_SCOPE) return fallback;

  try {
    const db = await getDb();
    const [row] = await db
      .select({ name: tenants.name })
      .from(tenants)
      .where(eq(tenants.id, session.siteId))
      .limit(1);
    return row ? { ...fallback, tenantName: row.name } : fallback;
  } catch {
    return fallback;
  }
}

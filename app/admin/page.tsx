import AdminPanel from "./AdminPanel";
import { getDb } from "@/db";
import { ensureSchema } from "@/db/migrate";
import { requirePlatformSession } from "@/lib/auth/guard";
import { buildPlatformOverview, type PlatformOverview } from "@/lib/platform/metrics";
import { viewerFor } from "@/lib/tenant/context";

export const dynamic = "force-dynamic";

const EMPTY_OVERVIEW: PlatformOverview = {
  tenantCount: 0,
  activeTenantCount: 0,
  trialTenantCount: 0,
  unitTotal: 0,
  blockTotal: 0,
  userTotal: 0,
  residentReceivableTotal: 0,
  residentCollectedTotal: 0,
  collectionRate: 0,
  tenants: [],
};

export default async function AdminPage() {
  const session = await requirePlatformSession("/admin");
  const viewer = await viewerFor(session);

  // D1 yoksa panel çökmez, boş sayılarla açılır — kiracı panelindeki davranışın aynısı.
  let overview = EMPTY_OVERVIEW;
  try {
    const db = await getDb();
    await ensureSchema(db);
    overview = await buildPlatformOverview(db);
  } catch {
    overview = EMPTY_OVERVIEW;
  }

  return <AdminPanel overview={overview} viewer={viewer} />;
}

import Site360App from "./Site360App";
import { buildSnapshot } from "@/lib/accrual/snapshot";
import { requireTenantSession } from "@/lib/auth/guard";
import { viewerFor } from "@/lib/tenant/context";

/** Tahakkuk durumu her istekte okunur; telafi taraması da burada tetiklenir. */
export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await requireTenantSession("/");
  const [snapshot, viewer] = await Promise.all([buildSnapshot(session.siteId), viewerFor(session)]);
  return <Site360App initialPath="/" snapshot={snapshot} viewer={viewer} />;
}

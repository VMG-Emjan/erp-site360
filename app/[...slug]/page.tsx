import Site360App from "../Site360App";
import { buildSnapshot } from "@/lib/accrual/snapshot";
import { requireTenantSession } from "@/lib/auth/guard";
import { viewerFor } from "@/lib/tenant/context";

export const dynamic = "force-dynamic";

export default async function Site360Route({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const path = `/${slug.join("/")}`;
  const session = await requireTenantSession(path);
  const [snapshot, viewer] = await Promise.all([buildSnapshot(session.siteId), viewerFor(session)]);
  return <Site360App initialPath={path} snapshot={snapshot} viewer={viewer} />;
}

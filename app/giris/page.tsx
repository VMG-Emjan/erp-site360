import { redirect } from "next/navigation";

import LoginForm from "./LoginForm";
import { currentSession, isPlatformAdmin } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";

/** Açık oturumu olan kullanıcı giriş ekranını görmez, ait olduğu panele gider. */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ devam?: string }>;
}) {
  const session = await currentSession();
  if (session) redirect(isPlatformAdmin(session) ? "/admin" : "/");

  const { devam } = await searchParams;
  const returnTo = devam && devam.startsWith("/") && !devam.startsWith("//") ? devam : "/";

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="login-brand">
          <span className="brand-mark">S</span>
          <span>
            Site<b>360</b>
          </span>
        </div>
        <h1>Panele giriş</h1>
        <p>Site yönetimi ve platform yönetimi aynı kapıdan girer; panelinizi hesabınız belirler.</p>
        <LoginForm returnTo={returnTo} />
        <p className="login-foot">
          Hesabınız yoksa site yöneticinizle görüşün. Parolanızı kimseyle paylaşmayın.
        </p>
      </section>
    </main>
  );
}

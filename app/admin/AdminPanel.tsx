"use client";

import { useState } from "react";

import type { PlatformOverview } from "@/lib/platform/metrics";
import type { Viewer } from "@/lib/tenant/context";

const STATUS_LABELS: Record<string, string> = {
  trial: "Deneme",
  active: "Aktif",
  suspended: "Askıda",
  cancelled: "İptal",
};

function tryFormat(value: number): string {
  return `₺${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value)}`;
}

function StatCard({ label, value, meta }: { label: string; value: string; meta: string }) {
  return (
    <article>
      <span>{label}</span>
      <b>{value}</b>
      <small>{meta}</small>
    </article>
  );
}

/**
 * Platform yönetim paneli.
 *
 * İki defter kasıtlı olarak ayrı kutulardadır ve tek toplamda birleşmez:
 * bizim müşteriden alacağımız ile müşterinin sakininden alacağı farklı
 * paralardır; toplanırsa ortaya hiçbir şey ifade etmeyen bir rakam çıkar.
 */
export default function AdminPanel({ overview, viewer }: { overview: PlatformOverview; viewer: Viewer }) {
  const [form, setForm] = useState({
    name: "",
    city: "",
    contactName: "",
    contactPhone: "",
    adminName: "",
    adminEmail: "",
    adminPassword: "",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  function update(key: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function createTenant(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch("/api/admin/kiracilar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        slug?: string;
      };

      if (!response.ok || data.ok === false) {
        setError(data.error ?? `İşlem başarısız (${response.status}).`);
        return;
      }

      setMessage(`"${form.name}" oluşturuldu. Yönetici ${form.adminEmail} ile giriş yapabilir.`);
      setForm({
        name: "",
        city: "",
        contactName: "",
        contactPhone: "",
        adminName: "",
        adminEmail: "",
        adminPassword: "",
      });
      window.location.reload();
    } catch {
      setError("Sunucuya ulaşılamadı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-shell">
      <header className="admin-top">
        <div className="login-brand">
          <span className="brand-mark">S</span>
          <span>
            Site<b>360</b>
          </span>
          <small>PLATFORM</small>
        </div>
        <div className="admin-user">
          <div>
            <b>{viewer.displayName}</b>
            <small>{viewer.email}</small>
          </div>
          <form method="post" action="/api/auth/cikis">
            <button type="submit" className="secondary">
              Çıkış
            </button>
          </form>
        </div>
      </header>

      <section className="content page-content">
        <div className="page-head">
          <div>
            <p>Platform / Genel bakış</p>
            <h1>Müşteri ve gelir paneli</h1>
            <span>Kayıtlı siteler, büyüklükleri ve tahsilat sağlığı.</span>
          </div>
          <button className="primary" onClick={() => setFormOpen((value) => !value)}>
            {formOpen ? "Formu kapat" : "＋ Yeni müşteri"}
          </button>
        </div>

        <div className="mini-stats admin-stats">
          <StatCard
            label="Kayıtlı müşteri"
            value={String(overview.tenantCount)}
            meta={`${overview.activeTenantCount} aktif · ${overview.trialTenantCount} deneme`}
          />
          <StatCard label="Bina / blok" value={String(overview.blockTotal)} meta="Tüm sitelerde toplam" />
          <StatCard label="Bağımsız bölüm" value={String(overview.unitTotal)} meta="Aktif daire ve dükkan" />
          <StatCard label="Panel kullanıcısı" value={String(overview.userTotal)} meta="Site yöneticileri" />
        </div>

        {formOpen && (
          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Yeni müşteri</h3>
                <p>Site kaydı ve ilk site yöneticisi birlikte oluşturulur.</p>
              </div>
            </div>
            <form className="dynamic-form admin-form" onSubmit={createTenant}>
              <label>
                <span>Site adı</span>
                <input required value={form.name} onChange={(event) => update("name", event.target.value)} />
              </label>
              <label>
                <span>Şehir</span>
                <input value={form.city} onChange={(event) => update("city", event.target.value)} />
              </label>
              <label>
                <span>Yetkili adı</span>
                <input
                  value={form.contactName}
                  onChange={(event) => update("contactName", event.target.value)}
                />
              </label>
              <label>
                <span>Telefon</span>
                <input
                  value={form.contactPhone}
                  onChange={(event) => update("contactPhone", event.target.value)}
                />
              </label>
              <label>
                <span>Yönetici adı</span>
                <input value={form.adminName} onChange={(event) => update("adminName", event.target.value)} />
              </label>
              <label>
                <span>Yönetici e-postası</span>
                <input
                  type="email"
                  required
                  value={form.adminEmail}
                  onChange={(event) => update("adminEmail", event.target.value)}
                />
              </label>
              <label className="full-field">
                <span>Geçici parola (en az 10 karakter, harf + rakam)</span>
                <input
                  type="text"
                  required
                  value={form.adminPassword}
                  onChange={(event) => update("adminPassword", event.target.value)}
                />
              </label>
              <div className="form-actions">
                <button className="primary" type="submit" disabled={busy}>
                  {busy ? "Oluşturuluyor…" : "Müşteriyi oluştur"}
                </button>
              </div>
            </form>
            {error && <p className="login-error">{error}</p>}
            {message && <p className="admin-ok">{message}</p>}
          </article>
        )}

        <div className="admin-ledgers">
          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Bizim alacağımız</h3>
                <p>Abonelik faturaları, POS komisyonu ve kar-zarar.</p>
              </div>
              <span className="simulation-pill warning">BAĞLI DEĞİL</span>
            </div>
            <div className="empty-state admin-empty">
              <b>Platform defteri henüz kurulmadı</b>
              <span>
                Abonelik, fatura ve POS mutabakat tabloları eklenmeden buraya sayı yazılmaz. Uydurma
                rakam göstermek yerine kutu boş bırakılmıştır.
              </span>
            </div>
          </article>

          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Müşterilerin tahsilat sağlığı</h3>
                <p>Sitelerin kendi sakinlerinden alacağı — churn erken uyarısı.</p>
              </div>
              <span className="simulation-pill live">CANLI VERİ</span>
            </div>
            <div className="admin-summary">
              <div>
                <span>Toplam açık alacak</span>
                <b>{tryFormat(overview.residentReceivableTotal)}</b>
              </div>
              <div>
                <span>Toplam tahsil edilen</span>
                <b>{tryFormat(overview.residentCollectedTotal)}</b>
              </div>
              <div>
                <span>Tahsilat oranı</span>
                <b>%{overview.collectionRate.toLocaleString("tr-TR")}</b>
              </div>
            </div>
          </article>
        </div>

        <article className="panel table-panel">
          <div className="panel-title">
            <div>
              <h3>Kayıtlı müşteriler</h3>
              <p>{overview.tenantCount} site · sayılar canlı veritabanından okunur.</p>
            </div>
            <span className="simulation-pill live">CANLI VERİ</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Şehir</th>
                  <th>Durum</th>
                  <th>Blok</th>
                  <th>Bölüm</th>
                  <th>Açık alacak</th>
                  <th>Tahsilat</th>
                  <th>Son dönem</th>
                </tr>
              </thead>
              <tbody>
                {overview.tenants.map((tenant) => (
                  <tr key={tenant.id}>
                    <td>
                      <b>{tenant.name}</b>
                      <small className="admin-slug">/{tenant.slug}</small>
                    </td>
                    <td>{tenant.city || "—"}</td>
                    <td>
                      <span className={`status ${tenant.status === "active" ? "success" : "warning"}`}>
                        {STATUS_LABELS[tenant.status] ?? tenant.status}
                      </span>
                    </td>
                    <td>{tenant.blockCount}</td>
                    <td>{tenant.unitCount}</td>
                    <td>{tryFormat(tenant.residentReceivable)}</td>
                    <td>%{tenant.collectionRate.toLocaleString("tr-TR")}</td>
                    <td>{tenant.lastEntryPeriod ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {overview.tenants.length === 0 && (
              <div className="empty-state">
                <b>Henüz müşteri yok</b>
                <span>“Yeni müşteri” ile ilk siteyi ve yöneticisini oluşturun.</span>
              </div>
            )}
          </div>
        </article>
      </section>
    </main>
  );
}

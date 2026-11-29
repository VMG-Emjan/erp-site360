"use client";

/**
 * Site360 ekranlarının paylaştığı küçük bileşenler.
 *
 * Daha önce Site360App içinde yerel tanımlardı; tahakkuk ekranları da aynı
 * başlık/istatistik kabuğunu kullandığı için buraya taşındı.
 */

import type { Field } from "./site360-content";
import type { ScreenDef } from "./site360-model";

export function DemoNotice({ compact = false }: { compact?: boolean }) {
  return <div className={`demo-note ${compact ? "compact" : ""}`}><span className="notice-icon">i</span><b>Site360 sunum ortamı</b><span>Bilgiler demo verisidir. Gerçek ödeme, banka bağlantısı veya ileti gönderimi yapılmaz.</span></div>;
}

/** Verinin gerçekten D1'den mi geldiğini gösteren rozet. */
export function DataOriginPill({ live }: { live: boolean }) {
  return <span className={`simulation-pill ${live ? "live" : ""}`}>{live ? "CANLI VERİ" : "DEMO VERİ"}</span>;
}

export function PageHead({ screen, action }: { screen: ScreenDef; action?: React.ReactNode }) {
  return <><div className="page-head"><div><p>{screen.family} / {screen.title}</p><h1>{screen.title}</h1><span>{screen.description}</span></div>{action}</div><DemoNotice compact /></>;
}

export function MiniStats({ items }: { items: [string, string, string][] }) {
  return <div className="mini-stats">{items.map(([label, value, meta]) => <article key={label}><span>{label}</span><b>{value}</b><small>{meta}</small></article>)}</div>;
}

export function FieldControl({ field }: { field: Field }) {
  const [label, type, options] = field;
  if (type === "textarea") return <label className="full-field"><span>{label}</span><textarea rows={5} placeholder={`${label} giriniz...`} /></label>;
  if (type === "select") return <label><span>{label}</span><select defaultValue=""><option value="" disabled>Seçiniz</option>{options?.map((option) => <option key={option}>{option}</option>)}</select></label>;
  return <label><span>{label}</span><input type={type} placeholder={type === "number" ? "0,00" : `${label} giriniz...`} /></label>;
}

/** D1 bağlı değilken ekranın neden demo veriye düştüğünü açıkça söyler. */
export function OfflineNotice({ reason }: { reason: string }) {
  return (
    <article className="panel offline-panel">
      <div className="panel-title">
        <div>
          <h3>Tahakkuk veritabanı bağlı değil</h3>
          <p>Bu ekran gerçek kayıt yazamaz; aşağıdaki sebep giderilene kadar salt demo görünümdedir.</p>
        </div>
        <span className="simulation-pill warning">BAĞLANTI YOK</span>
      </div>
      <p className="offline-reason">{reason || "Bilinmeyen sebep."}</p>
      <ol className="offline-steps">
        <li><code>.openai/hosting.json</code> içinde <code>&quot;d1&quot;: &quot;DB&quot;</code> olmalı.</li>
        <li><code>npm run db:generate</code> ile üretilen migration veritabanına uygulanmalı.</li>
        <li>Yerel geliştirmede <code>npm run dev</code> Miniflare D1&apos;i otomatik simüle eder.</li>
      </ol>
    </article>
  );
}

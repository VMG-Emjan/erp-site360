"use client";

import { useEffect, useMemo, useState } from "react";
import { aiScreen, dashboardScreen, navGroups, notificationScreen, screenFromPath, type ScreenDef } from "./site360-model";
import { communicationHistoryRows, formConfigs, reportConfigs, residentRows, tableConfigs, transactionRows, type Field, type TableConfig } from "./site360-content";
import { DataOriginPill, DemoNotice, FieldControl, MiniStats, PageHead } from "./ui-kit";
import { LiveDataProvider, useLiveData } from "./live-data";
import { liveDashboardStats, liveReportConfig, liveTableConfig } from "./live-screens";
import AutomationScreen from "./screens/AutomationScreen";
import IndexDefinitionsScreen from "./screens/IndexDefinitionsScreen";
import type { AccrualSnapshot } from "@/lib/accrual/snapshot";

type ModalState = { title: string; description: string; fields?: Field[]; details?: [string, string][] } | null;

const dashboardStats = [
  ["Tahakkuk Eden Gelir", "₺121.100", "31 işlem tahakkuk etti", "green"],
  ["Tahakkuk Eden Gider", "₺76.794", "12 işlem tahakkuk etti", "orange"],
  ["Tahsil Edilmemiş Alacak", "₺174.648", "₺606.307 kasaya girdi", "red"],
  ["Ödenmemiş Gider", "₺0", "₺455.718 ödendi", "blue"],
];

function exportTable(title: string, columns: string[], rows: string[][], format: "CSV" | "Excel", notify: (message: string) => void) {
  const separator = format === "CSV" ? ";" : "\t";
  const payload = [columns, ...rows].map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(separator)).join("\n");
  const blob = new Blob(["\ufeff" + payload], { type: format === "CSV" ? "text/csv;charset=utf-8" : "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${title.toLocaleLowerCase("tr").replace(/[^a-z0-9çğıöşü]+/gi, "-")}.${format === "CSV" ? "csv" : "xls"}`;
  anchor.click();
  URL.revokeObjectURL(url);
  notify(`${format} demo çıktısı indirildi.`);
}

function DataTable({ title, config, notify, openModal, live = false }: { title: string; config: TableConfig; notify: (message: string) => void; openModal: (modal: ModalState) => void; live?: boolean }) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const pageSize = 5;
  const visible = useMemo(() => config.rows.filter((row) => {
    const searchMatch = row.join(" ").toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr"));
    const selected = Object.values(filters).filter((value) => value && !value.startsWith("Tüm"));
    return searchMatch && selected.every((value) => row.join(" ").toLocaleLowerCase("tr").includes(value.toLocaleLowerCase("tr")) || config.filters.some((filter) => filter[1].includes(value)));
  }), [config, filters, query]);
  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = visible.slice((safePage - 1) * pageSize, safePage * pageSize);
  return <article className="panel table-panel">
    <div className="panel-title"><div><h3>{config.headline}</h3><p>{config.helper}</p></div><DataOriginPill live={live} /></div>
    <div className="filter-bar">
      {config.filters.map(([label, options]) => <label key={label}><span>{label}</span><select value={filters[label] ?? options[0]} onChange={(event) => { setFilters((current) => ({ ...current, [label]: event.target.value })); setPage(1); }}>{options.map((option) => <option key={option}>{option}</option>)}</select></label>)}
      <label className="grow"><span>Ara</span><input value={query} placeholder="Tabloda ara..." onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
      <div className="export-buttons"><button onClick={() => exportTable(title, config.columns, visible, "CSV", notify)}>CSV</button><button onClick={() => exportTable(title, config.columns, visible, "Excel", notify)}>Excel</button><button onClick={() => openModal({ title: `${title} PDF önizlemesi`, description: `${visible.length} kayıtlı demo rapor yazdırmaya hazır.`, details: [["Rapor", title], ["Kayıt", String(visible.length)], ["Dönem", "Ağustos 2026"]] })}>PDF</button></div>
    </div>
    <div className="table-wrap"><table><thead><tr>{config.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{pageRows.map((row, rowIndex) => <tr key={`${row[0]}-${rowIndex}`}>{config.columns.map((column, columnIndex) => {
      const value = row[columnIndex] ?? "—";
      const isAction = column === "İşlem";
      const isStatus = ["Durum", "Eşleşme", "Bağlantı"].includes(column);
      const moneyClass = value.startsWith("-") ? "negative-text" : value.startsWith("+") ? "positive-text" : "";
      return <td key={`${column}-${columnIndex}`} className={moneyClass}>{isAction ? <button className="row-action" onClick={() => openModal({ title: `${title} · ${row[0]}`, description: "Seçili demo kaydın ayrıntıları.", details: config.columns.slice(0, -1).map((key, index) => [key, row[index] ?? "—"]) })}>{value}</button> : isStatus ? <span className={`status ${/aktif|başarılı|tamam|onay|ödendi|okundu|kapalı/i.test(value) ? "success" : "warning"}`}>{value}</span> : value}</td>;
    })}</tr>)}</tbody></table>{pageRows.length === 0 && <div className="empty-state"><b>Sonuç bulunamadı</b><span>Filtreleri değiştirip tekrar deneyin.</span></div>}</div>
    <div className="table-foot"><span>{visible.length} kayıttan {(safePage - 1) * pageSize + (visible.length ? 1 : 0)}–{Math.min(safePage * pageSize, visible.length)} arası gösteriliyor</span><div><button disabled={safePage === 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Önceki</button><button className="current">{safePage}</button><button disabled={safePage === totalPages} onClick={() => setPage((value) => Math.min(totalPages, value + 1))}>Sonraki</button></div></div>
  </article>;
}

function EntityScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  const { snapshot } = useLiveData();
  const liveConfig = liveTableConfig(screen.id, snapshot);
  const config = liveConfig ?? tableConfigs[screen.id];
  if (!config) return null;
  return <div className="content page-content"><PageHead screen={screen} action={<button className="primary" onClick={() => openModal({ title: config.action, description: `${screen.title} için yeni demo kayıt formu.`, fields: [["Başlık / ad", "text"], ["Durum", "select", ["Aktif", "Taslak"]], ["Açıklama", "textarea"]] })}>＋ {config.action}</button>} /><MiniStats items={config.stats} /><DataTable title={screen.title} config={config} notify={notify} openModal={openModal} live={Boolean(liveConfig)} /></div>;
}

function FormScreen({ screen, notify }: { screen: ScreenDef; notify: (message: string) => void }) {
  const config = formConfigs[screen.id];
  if (!config) return null;
  return <div className="content page-content"><PageHead screen={screen} /><div className="form-layout"><article className="panel form-panel"><div className="panel-title"><div><h3>{config.headline}</h3><p>{config.helper}</p></div><span className="simulation-pill">SİMÜLASYON</span></div><div className="dynamic-form">{config.fields.map((field) => <FieldControl field={field} key={field[0]} />)}</div><div className="form-actions"><button className="secondary" onClick={() => notify("Demo form temizlendi.")}>Temizle</button><button className="primary" onClick={() => notify(`${config.action} tamamlandı; gerçek kayıt veya finans işlemi yapılmadı.`)}>{config.action}</button></div></article><aside className="panel form-summary"><h3>İşlem özeti</h3>{config.summary.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}<div className="safety-card"><span>✓</span><div><b>Güvenli demo</b><p>Bu form yalnızca sunum davranışını gösterir.</p></div></div></aside></div></div>;
}

function UnitScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  const [block, setBlock] = useState("A Blok");
  const occupied = [true, true, true, true, false, true, true, true, false, true];
  return <div className="content page-content"><PageHead screen={screen} action={<button className="primary" onClick={() => openModal({ title: "Mesken ekle", description: "Yeni bağımsız bölüm demo formu.", fields: [["Blok", "select", ["A Blok", "B Blok", "C Blok"]], ["Kapı no", "number"], ["Mesken tipi", "select", ["Standart daire", "Bahçe katı", "Dubleks"]]] })}>＋ Mesken ekle</button>} /><div className="selection-strip"><label><span>Site seçimi</span><select><option>Esma Caddesi Sitesi</option></select></label><label><span>Blok / bina seçimi</span><select value={block} onChange={(event) => setBlock(event.target.value)}><option>A Blok</option><option>B Blok</option><option>C Blok</option></select></label><div><b>{block}</b><span>10 bağımsız bölüm · 8 dolu</span></div></div><div className="unit-grid">{occupied.map((isOccupied, index) => <button key={index} onClick={() => openModal({ title: `${block} · Daire ${index + 1}`, description: "Bağımsız bölüm demo ayrıntıları.", details: [["Durum", isOccupied ? "Dolu" : "Boş"], ["Tip", index > 7 ? "Dubleks" : "Standart daire"], ["Aidat grubu", index > 7 ? "AG-03" : "AG-01"]] })}><span className={isOccupied ? "unit-status occupied" : "unit-status vacant"}>{isOccupied ? "Dolu" : "Boş"}</span><b>{index + 1}</b><small>{isOccupied ? residentRows[index % residentRows.length][2] : "Sakin atanmamış"}</small><i>Detayları aç →</i></button>)}</div><button className="text-button unit-help" onClick={() => notify("Turuncu işaretli meskenler kiracı kullanımındadır.")}>Mesken renkleri hakkında bilgi</button></div>;
}

function CollectionScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  const config: TableConfig = { headline: "Daire borç listesi", helper: "Mesken seçerek demo tahsilat girin", action: "Tahsilat gir", stats: [["Toplam alacak", "₺174.648", "21 borçlu"], ["Bu ay tahsilat", "₺96.450", "27 işlem"], ["Tahsilat oranı", "%79", "+%8 geçen aya göre"]], filters: [["Blok", ["Tümü", "A Blok", "B Blok", "C Blok"]], ["Borç durumu", ["Tümü", "Borçlu", "Borcu yoktur"]]], columns: ["Blok", "Kapı", "Sakin", "Tür", "Bakiye", "İşlem"], rows: residentRows.map((row) => [...row, row[4].startsWith("-") ? "Tahsilat" : "Detay"]) };
  return <div className="content page-content"><PageHead screen={screen} action={<button className="primary" onClick={() => openModal({ title: "Gelir tahsilatı", description: "Seçilen mesken için demo ödeme girişi.", fields: [["Mesken", "select", ["A / 2", "A / 3", "B / 2"]], ["Kasa", "select", ["Ziraat - Aidat", "Yapı Kredi", "Nakit Kasa"]], ["Ödeme türü", "select", ["Aidat", "Ek gider"]], ["Tutar", "number"]] })}>＋ Tahsilat gir</button>} /><MiniStats items={config.stats} /><DataTable title={screen.title} config={config} notify={notify} openModal={openModal} /></div>;
}

function SettingsScreen({ screen, notify }: { screen: ScreenDef; notify: (message: string) => void }) {
  const settingMap: Record<string, [string, string, boolean][]> = {
    "finance-settings": [["Otomatik tahakkuk", "Her ayın 1'i", true], ["Gecikme faizi", "%4,5 aylık", true], ["Kuruş yuvarlama", "Tam liraya", false]],
    "online-payment-settings": [["İyzico demo görünümü", "Bağlantı kapalı", true], ["Kart komisyonu", "%2,64", true], ["Taksit seçeneği", "Kapalı", false]],
  };
  const rows = settingMap[screen.id];
  return <div className="content page-content"><PageHead screen={screen} /><div className="settings-layout"><article className="panel"><div className="panel-title"><div><h3>{screen.title}</h3><p>{screen.description}</p></div><span className="simulation-pill">DEMO AYAR</span></div><div className="setting-list">{rows.map(([label, value, enabled]) => <div key={label}><span><b>{label}</b><small>{value}</small></span><input aria-label={label} type="checkbox" defaultChecked={enabled} /></div>)}</div><div className="form-actions"><button className="primary" onClick={() => notify("Demo ayar tercihleri kaydedildi.")}>Ayarları demo kaydet</button></div></article><aside className="panel form-summary"><h3>Güvenlik sınırı</h3><p>Ödeme sağlayıcısı, banka hesabı veya gerçek anahtar bağlanmamıştır.</p><div className="safety-card"><span>✓</span><div><b>Simülasyon etkin</b><p>Ayarlar yalnızca bu tarayıcı oturumunda görünür.</p></div></div></aside></div></div>;
}

function ReportsScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  const { snapshot } = useLiveData();
  const liveConfig = liveReportConfig(screen.id, snapshot);
  const config = liveConfig ?? reportConfigs[screen.id];
  const tableConfig: TableConfig = { headline: `${screen.title} detayları`, helper: screen.description, action: "Rapor hazırla", stats: config.metrics, filters: [["Dönem", ["Ağustos 2026", "Temmuz 2026", "2026 yılı"]], ["Site", ["Esma Caddesi Sitesi"]]], columns: config.columns, rows: config.rows };
  return <div className="content page-content"><PageHead screen={screen} action={<button className="primary" onClick={() => openModal({ title: `${screen.title} rapor önizlemesi`, description: "Filtrelenmiş demo rapor oluşturuldu.", details: [["Site", "Esma Caddesi Sitesi"], ["Dönem", "Ağustos 2026"], ["Kayıt", String(config.rows.length)]] })}>Raporu hazırla</button>} /><MiniStats items={config.metrics} /><div className="report-visual-grid"><article className="panel"><div className="panel-title"><div><h3>{screen.title} grafiği</h3><p>Seçili rapora özgü dağılım</p></div><DataOriginPill live={Boolean(liveConfig)} /></div><div className="report-bars">{config.chartLabels.map((label, index) => <div key={label}><span>{label}</span><i><b style={{ width: `${config.chartValues[index]}%` }} /></i><strong>%{config.chartValues[index]}</strong></div>)}</div></article><article className="panel report-insight"><h3>Rapor notu</h3><p>{screen.description}. Değerler Ağustos 2026 demo dönemiyle sınırlıdır.</p><div><span>Son güncelleme</span><b>21 Ağu 2026 · 14:30</b></div><div><span>Veri kapsamı</span><b>Esma Caddesi Sitesi</b></div></article></div><DataTable title={screen.title} config={tableConfig} notify={notify} openModal={openModal} live={Boolean(liveConfig)} /></div>;
}

function CommunicationScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  const [message, setMessage] = useState(screen.id.includes("debt") ? "Değerli site sakinimiz, güncel borç bakiyenizi Site360 üzerinden inceleyebilirsiniz." : "Değerli site sakinimiz, yönetim duyurumuzu bilgilerinize sunarız.");
  if (screen.kind === "message-history") {
    const channel = screen.category === "WHATSAPP" ? "WHATSAPP" : "SMS";
    const config: TableConfig = { headline: `${channel === "WHATSAPP" ? "WhatsApp" : "SMS"} gönderim geçmişi`, helper: "Demo ileti teslim ve okunma kayıtları", action: "Listeyi yenile", stats: [["Toplam gönderim", channel === "SMS" ? "184" : "96", "Ağustos"], ["Teslim oranı", channel === "SMS" ? "%97" : "%94", "Demo kayıt"], ["Hatalı", channel === "SMS" ? "3" : "2", "Kontrol gerekli"]], filters: [["Durum", ["Tümü", "Teslim edildi", "Bekliyor"]]], columns: ["Log ID", "Alıcı", "Mesaj", "Gönderim zamanı", "Durum", "İşlem"], rows: communicationHistoryRows[channel].map((row) => [...row, "Detay"]) };
    return <div className="content page-content"><PageHead screen={screen} /><MiniStats items={config.stats} /><DataTable title={screen.title} config={config} notify={notify} openModal={openModal} /></div>;
  }
  if (["announcement-list", "survey-list", "complaints"].includes(screen.kind)) return <EntityScreen screen={screen} notify={notify} openModal={openModal} />;
  if (screen.kind === "survey-create") return <FormScreen screen={screen} notify={notify} />;
  if (screen.kind === "emergency") return <div className="content page-content"><PageHead screen={screen} /><div className="emergency-layout"><article className="emergency-card"><span>!</span><div><h2>Acil durum bildirimi</h2><p>Bu alan sadece sunum içindir; gerçek SMS, WhatsApp, siren veya çağrı tetiklenmez.</p></div></article><article className="panel form-panel"><div className="dynamic-form"><FieldControl field={["Olay türü", "select", ["Yangın", "Su baskını", "Elektrik kesintisi", "Diğer"]]} /><FieldControl field={["Hedef kitle", "select", ["Tüm site", "A Blok", "B Blok", "C Blok"]]} /><FieldControl field={["Acil durum mesajı", "textarea"]} /></div><div className="channel-checks"><label><input type="checkbox" defaultChecked /> SMS önizlemesi</label><label><input type="checkbox" defaultChecked /> WhatsApp önizlemesi</label><label><input type="checkbox" /> E-posta önizlemesi</label></div><div className="form-actions"><button className="danger-demo" onClick={() => notify("Acil durum gönderimi yalnızca simüle edildi.")}>Acil durum simülasyonu</button></div></article></div></div>;

  const channel = screen.category === "WHATSAPP" ? "WhatsApp" : screen.category === "E-POSTA" ? "E-Posta" : "SMS";
  const audience = screen.id.includes("units") ? "Seçili daireler" : screen.id.includes("people") ? "Seçili kişiler" : screen.id.includes("debt") ? "Borçlu meskenler" : "Tüm site sakinleri";
  return <div className="content page-content"><PageHead screen={screen} /><div className="comm-grid"><article className="panel form-panel"><div className="panel-title"><div><h3>{channel} gönderim paneli</h3><p>{audience} için demo ileti hazırlayın</p></div><span className="simulation-pill">GÖNDERİM KAPALI</span></div><div className="dynamic-form"><FieldControl field={["Site", "select", ["Esma Caddesi Sitesi"]]} /><FieldControl field={["Alıcı grubu", "select", [audience]]} />{channel === "E-Posta" && <FieldControl field={["Konu", "text"]} />}<label className="full-field"><span>Mesaj</span><textarea rows={7} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={480} /><small>{message.length} / 480 karakter</small></label></div><div className="form-actions"><button className="secondary" onClick={() => openModal({ title: `${channel} önizlemesi`, description: message, details: [["Alıcı", audience], ["Kanal", channel], ["Durum", "Gönderilmedi"]] })}>Taslak önizle</button><button className="primary" onClick={() => notify(`${channel} gönderimi demo olarak simüle edildi; gerçek ileti gönderilmedi.`)}>Gönderimi simüle et</button></div></article><article className="panel phone-panel"><div className="phone"><div className="phone-top"><span>Site360 · {channel}</span><small>şimdi</small></div><div className="message-bubble">{message}</div><div className="phone-bottom">Bu yalnızca canlı önizlemedir.</div></div><div className="safety-card"><span>✓</span><div><b>Güvenli demo modu</b><p>Herhangi bir ileti servisine bağlantı kurulmaz.</p></div></div></article></div></div>;
}

function BankScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  if (["bank-unmatched", "bank-success", "bank-settings"].includes(screen.kind)) return <EntityScreen screen={screen} notify={notify} openModal={openModal} />;
  const steps = [["1", "Hareket alınır", "Demo banka ekstresi okunur."], ["2", "Açıklama analiz edilir", "Daire, ad veya referans bilgisi aranır."], ["3", "Meskenle eşleştirilir", "Uygun borç kaydı önerilir."], ["4", "Yönetici kontrol eder", "Demo onayıyla tahsilat görünümü oluşur."]];
  return <div className="content page-content"><PageHead screen={screen} /><div className="bank-hero"><div><span className="hero-icon">◫</span><div><h2>Banka hareketi eşleştirme akışı</h2><p>Gerçek hesap bağlantısı olmadan sistem davranışını gösterir.</p></div></div><span className="simulation-pill dark">DEMO BAĞLANTI</span></div><div className="process-grid">{steps.map(([number, title, description]) => <article className="panel" key={number}><span>{number}</span><h3>{title}</h3><p>{description}</p></article>)}</div><article className="panel process-example"><div><b>Örnek banka açıklaması</b><p>BURCU ONUR A2 AGUSTOS AIDAT</p></div><span>→</span><div><b>Önerilen eşleşme</b><p>A Blok · Daire 2 · ₺3.500</p></div><button className="primary" onClick={() => notify("Örnek hareket demo olarak eşleştirildi.")}>Eşleşmeyi simüle et</button></article></div>;
}

function AccountingScreen({ screen, notify, openModal }: { screen: ScreenDef; notify: (message: string) => void; openModal: (modal: ModalState) => void }) {
  if (["account-plan", "journal", "ledger", "trial-balance"].includes(screen.kind)) return <EntityScreen screen={screen} notify={notify} openModal={openModal} />;
  if (screen.kind === "income-statement") return <div className="content page-content"><PageHead screen={screen} /><MiniStats items={[["Net satışlar", "₺606.307", "2026 dönemi"], ["Faaliyet giderleri", "₺455.718", "%75,2"], ["Dönem sonucu", "₺150.589", "Pozitif"]]} /><div className="statement-grid"><article className="panel"><h3>Gelirler</h3>{[["Aidat gelirleri", "₺414.200"], ["Demirbaş fonu", "₺92.450"], ["Diğer gelirler", "₺99.657"]].map(([key, value]) => <div key={key}><span>{key}</span><b>{value}</b></div>)}<strong><span>Toplam gelir</span>₺606.307</strong></article><article className="panel"><h3>Giderler</h3>{[["Personel", "₺184.500"], ["Enerji", "₺84.300"], ["Bakım ve diğer", "₺186.918"]].map(([key, value]) => <div key={key}><span>{key}</span><b>{value}</b></div>)}<strong><span>Toplam gider</span>₺455.718</strong></article></div></div>;
  if (screen.kind === "balance-sheet") return <div className="content page-content"><PageHead screen={screen} /><div className="balance-grid"><article className="panel"><div className="balance-head"><h3>Varlıklar</h3><b>₺329.400</b></div>{[["Hazır değerler", "₺150.589"], ["Ticari alacaklar", "₺174.648"], ["Diğer varlıklar", "₺4.163"]].map(([key, value]) => <div key={key}><span>{key}</span><b>{value}</b></div>)}</article><article className="panel"><div className="balance-head"><h3>Kaynaklar</h3><b>₺329.400</b></div>{[["Kısa vadeli borçlar", "₺76.794"], ["Dönem fazlası", "₺150.589"], ["Özkaynaklar", "₺102.017"]].map(([key, value]) => <div key={key}><span>{key}</span><b>{value}</b></div>)}</article></div><div className="balance-proof"><span>✓</span><div><b>Bilanço dengede</b><p>Varlık ve kaynak toplamları eşittir.</p></div></div></div>;
  const checks = [["Tüm yevmiye fişleri onaylandı", true], ["Mizan borç ve alacak toplamları dengeli", true], ["Banka mutabakatı tamamlandı", true], ["2 gider belgesi kontrol bekliyor", false], ["Dönem yedeği oluşturuldu", true]];
  return <div className="content page-content"><PageHead screen={screen} /><article className="panel closing-panel"><div className="panel-title"><div><h3>Ağustos 2026 kapanış kontrolü</h3><p>Dönem kapanışından önce zorunlu demo kontrolleri</p></div><span className="simulation-pill">KAPANIŞ YAPILMAZ</span></div><div className="closing-progress"><i><b style={{ width: "80%" }} /></i><span>4 / 5 kontrol tamamlandı</span></div><div className="check-list">{checks.map(([label, done]) => <div key={String(label)}><span className={done ? "check-ok" : "check-warn"}>{done ? "✓" : "!"}</span><b>{label}</b><small>{done ? "Tamamlandı" : "İşlem gerekli"}</small></div>)}</div><div className="form-actions"><button className="primary" onClick={() => notify("Dönem kapanışı yalnızca simüle edildi; kayıtlar değişmedi.")}>Kapanışı simüle et</button></div></article></div>;
}

function NotificationsScreen({ screen, openModal }: { screen: ScreenDef; openModal: (modal: ModalState) => void }) {
  const notices = [["Finans", "3 banka hareketi eşleşti", "5 dakika önce", "success"], ["Arıza", "B Blok asansör talebi güncellendi", "42 dakika önce", "warning"], ["Tahsilat", "A Blok 4 numaralı daire ödeme yaptı", "2 saat önce", "success"], ["Hatırlatma", "2 gider belgesi kontrol bekliyor", "Dün", "warning"]];
  return <div className="content page-content"><PageHead screen={screen} /><div className="notification-layout"><article className="panel notification-list"><div className="panel-title"><div><h3>Son bildirimler</h3><p>Finans ve operasyon hareketleri</p></div><button className="secondary">Tümünü okundu işaretle</button></div>{notices.map(([type, text, time, tone]) => <button key={text} onClick={() => openModal({ title: text, description: `${type} bildirimi`, details: [["Zaman", time], ["Durum", tone === "success" ? "Tamamlandı" : "Kontrol gerekli"]] })}><span className={tone}>{type[0]}</span><p><b>{text}</b><small>{type} · {time}</small></p><i>→</i></button>)}</article><aside className="panel preference-card"><h3>Bildirim tercihleri</h3><label><span>Finans hareketleri</span><input type="checkbox" defaultChecked /></label><label><span>Arıza bildirimleri</span><input type="checkbox" defaultChecked /></label><label><span>Yaklaşan vadeler</span><input type="checkbox" defaultChecked /></label><label><span>Haftalık özet</span><input type="checkbox" /></label></aside></div></div>;
}

function AiScreen({ screen, notify }: { screen: ScreenDef; notify: (message: string) => void }) {
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState("");
  function ask() { if (!prompt.trim()) return; setAnswer(prompt.includes("borç") ? "Demo verilere göre en yüksek toplam borç A Blok'ta: ₺72.460. En yüksek bireysel bakiye A Blok / 7'de ₺18.860." : "Ağustos 2026 döneminde ₺121.100 gelir tahakkuk etti, ₺76.794 gider oluştu ve tahsilat oranı %79 olarak görünüyor."); notify("Site360 Zeka demo yanıtı hazırlandı."); }
  return <div className="content page-content"><PageHead screen={screen} /><div className="ai-layout"><article className="ai-welcome"><span>✦</span><h2>Site360 Zeka</h2><p>Demo verileriyle yönetim özeti ve karşılaştırma üretir.</p><div className="prompt-suggestions">{["Bu ayın finans özetini çıkar", "En yüksek borçlu blok hangisi?", "Yönetim kurulu için gündem hazırla"].map((text) => <button key={text} onClick={() => setPrompt(text)}>{text}<span>→</span></button>)}</div>{answer && <div className="ai-answer"><b>Site360 Zeka</b><p>{answer}</p></div>}<div className="ai-input"><input value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Demo verileri hakkında sorun..." onKeyDown={(event) => { if (event.key === "Enter") ask(); }} /><button onClick={ask}>Gönder</button></div></article><aside className="panel ai-side"><h3>Bugünün özeti</h3><p>Tahsilat oranı geçen aya göre <b>%8 arttı.</b></p><p>21 meskenin ödemesi bekleniyor.</p><p>3 operasyon kaydı kontrol gerektiriyor.</p></aside></div></div>;
}

function Dashboard({ navigate, openModal }: { navigate: (path: string) => void; openModal: (modal: ModalState) => void }) {
  const { snapshot } = useLiveData();
  const stats = liveDashboardStats(snapshot) ?? dashboardStats;
  const [period, setPeriod] = useState("Ağustos 2026");
  return <><div className="property-bar"><div><span className="building-icon">▥</span><div><h1>Esma Caddesi Sitesi</h1><p><b>3</b> blok · <b>30</b> daire · <b>30</b> kişi</p></div></div><button className="primary" onClick={() => openModal({ title: "Bakiye yükle", description: "Demo tahsilat işlemi.", fields: [["Site", "select", ["Esma Caddesi Sitesi"]], ["Mesken", "select", ["A / 2", "A / 3", "B / 2"]], ["Kasa", "select", ["Ziraat - Aidat", "Yapı Kredi", "Nakit Kasa"]], ["Tutar", "number"]] })}>Bakiye yükle</button></div><DemoNotice /><div className="content dashboard-content"><div className="section-heading"><div><span>BU DÖNEM</span><h2>{period}</h2></div><select className="period" value={period} onChange={(event) => setPeriod(event.target.value)}><option>Ağustos 2026</option><option>Temmuz 2026</option></select></div><div className="stats-grid">{stats.map(([label, value, meta, tone]) => <article className={`stat-card ${tone}`} key={label}><span className="stat-label">{label}</span><strong>{value}</strong><small>{meta}</small></article>)}</div><div className="overview-grid"><article className="panel chart-panel"><div className="panel-title"><div><h3>Gelir / gider seyri</h3><p>Son 6 aylık demo özeti</p></div><span className="legend"><i className="income-dot" /> Gelir <i className="expense-dot" /> Gider</span></div><div className="chart-bars">{[58, 72, 48, 84, 69, 92].map((height, index) => <div className="month" key={index}><span className="income" style={{ height: `${height}%` }} /><span className="expense" style={{ height: `${Math.max(30, height - 24)}%` }} /><small>{["Mar", "Nis", "May", "Haz", "Tem", "Ağu"][index]}</small></div>)}</div></article><article className="panel cash-panel"><div className="panel-title"><div><h3>Kasalar</h3><p>Güncel demo bakiyeleri</p></div><strong>₺150.589</strong></div><ul><li><span className="dot navy" />Nakit Kasa <b>-₺4.163</b></li><li><span className="dot blue" />Ziraat Bankası <b>₺66.160</b></li><li><span className="dot cyan" />Yapı Kredi <b>₺88.592</b></li></ul></article></div><div className="lower-grid"><article className="panel"><div className="panel-title"><div><h3>Son işlemler</h3><p>Finans hareketleri</p></div><button className="text-button" onClick={() => navigate("/raporlar/islem-dokumu")}>Tümünü gör</button></div><div className="activity-list">{transactionRows.slice(0, 4).map((row, index) => <div key={index}><span className={row[4].startsWith("+") ? "activity-icon positive" : "activity-icon negative"}>{row[4].startsWith("+") ? "↙" : "↗"}</span><p><b>{row[1]}</b><small>{row[2]} · {row[0]}</small></p><strong className={row[4].startsWith("+") ? "positive-text" : "negative-text"}>{row[4]}</strong></div>)}</div></article><article className="panel quick-panel"><div className="panel-title"><div><h3>Hızlı işlemler</h3><p>Sık kullanılan demo akışları</p></div></div><div className="quick-grid"><button onClick={() => navigate("/finans/gelir/tahsilat")}><span>₺</span>Tahsilat gir</button><button onClick={() => navigate("/finans/gider/yeni")}><span>＋</span>Gider oluştur</button><button onClick={() => navigate("/iletisim/duyurular")}><span>✉</span>Duyuru hazırla</button><button onClick={() => navigate("/raporlar/hesap-ozeti")}><span>▤</span>Rapor al</button></div></article></div></div></>;
}

function ActionModal({ modal, close, notify }: { modal: Exclude<ModalState, null>; close: () => void; notify: (message: string) => void }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="modal-icon">◇</span><div><h2 id="modal-title">{modal.title}</h2><p>{modal.description}</p></div></div><button aria-label="Kapat" onClick={close}>×</button></div><div className="modal-body">{modal.fields && <div className="dynamic-form">{modal.fields.map((field) => <FieldControl field={field} key={field[0]} />)}</div>}{modal.details && <div className="detail-list">{modal.details.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>}<DemoNotice compact /></div><div className="modal-actions"><button className="secondary" onClick={close}>Kapat</button>{modal.fields && <button className="primary" onClick={() => { close(); notify("Demo işlem tamamlandı; gerçek kayıt oluşturulmadı."); }}>Demo işlemi tamamla</button>}</div></section></div>;
}

/** Oturumdaki kişi ve kiracı — üst çubuktaki profil kartını gerçek yapar. */
export type Viewer = { displayName: string; email: string; tenantName: string; role: string };

const ROLE_LABELS: Record<string, string> = {
  platform_admin: "Platform yöneticisi",
  tenant_admin: "Site yöneticisi",
  tenant_user: "Site kullanıcısı",
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S3";
  return parts.slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("tr") ?? "").join("");
}

function Site360Workspace({ initialPath = "/", viewer }: { initialPath?: string; viewer: Viewer }) {
  const [screen, setScreen] = useState(() => screenFromPath(initialPath));
  const [openGroup, setOpenGroup] = useState(screen.groupId === "general" ? "" : screen.groupId);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ModalState>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const searchResults = search.length > 1 ? residentRows.filter((row) => row[2].toLocaleLowerCase("tr").includes(search.toLocaleLowerCase("tr"))).slice(0, 4) : [];

  useEffect(() => {
    const sync = () => { const next = screenFromPath(window.location.pathname); setScreen(next); setOpenGroup(next.groupId === "general" ? "" : next.groupId); };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  function notify(message: string) { setToast(message); window.setTimeout(() => setToast(""), 3200); }
  function navigate(path: string) { if (window.location.pathname !== path) window.history.pushState({}, "", path); const next = screenFromPath(path); setScreen(next); setOpenGroup(next.groupId === "general" ? "" : next.groupId); setMobileOpen(false); setSearch(""); window.scrollTo({ top: 0, behavior: "smooth" }); }

  let body: React.ReactNode;
  if (screen.kind === "dashboard") body = <Dashboard navigate={navigate} openModal={setModal} />;
  else if (screen.kind === "notifications") body = <NotificationsScreen screen={screen} openModal={setModal} />;
  else if (screen.kind === "ai") body = <AiScreen screen={screen} notify={notify} />;
  else if (screen.kind === "automation") body = <AutomationScreen screen={screen} notify={notify} />;
  else if (screen.kind === "index-definitions") body = <IndexDefinitionsScreen screen={screen} notify={notify} />;
  else if (screen.kind === "unit-list") body = <UnitScreen screen={screen} notify={notify} openModal={setModal} />;
  else if (screen.kind === "income-collection") body = <CollectionScreen screen={screen} notify={notify} openModal={setModal} />;
  else if (["finance-settings", "online-payment-settings"].includes(screen.kind)) body = <SettingsScreen screen={screen} notify={notify} />;
  else if (formConfigs[screen.id]) body = <FormScreen screen={screen} notify={notify} />;
  else if (screen.kind === "report") body = <ReportsScreen screen={screen} notify={notify} openModal={setModal} />;
  else if (["send", "message-history", "announcement-list", "survey-create", "survey-list", "complaints", "emergency"].includes(screen.kind)) body = <CommunicationScreen screen={screen} notify={notify} openModal={setModal} />;
  else if (screen.kind.startsWith("bank-")) body = <BankScreen screen={screen} notify={notify} openModal={setModal} />;
  else if (["account-plan", "journal", "ledger", "trial-balance", "income-statement", "balance-sheet", "period-close"].includes(screen.kind)) body = <AccountingScreen screen={screen} notify={notify} openModal={setModal} />;
  else body = <EntityScreen screen={screen} notify={notify} openModal={setModal} />;

  return <main className="app-shell">
    {mobileOpen && <button className="sidebar-scrim" aria-label="Menüyü kapat" onClick={() => setMobileOpen(false)} />}
    <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}><button className="brand" onClick={() => navigate("/")}><span className="brand-mark">S</span><span>Site<b>360</b></span><small>YÖNETİM</small></button><nav><p className="nav-kicker">GENEL</p><button className={`nav-link ${screen.id === dashboardScreen.id ? "active" : ""}`} onClick={() => navigate(dashboardScreen.path)}><span>⌂</span>{dashboardScreen.title}</button><button className={`nav-link ${screen.id === notificationScreen.id ? "active" : ""}`} onClick={() => navigate(notificationScreen.path)}><span>◉</span>{notificationScreen.title}<i>4</i></button><button className={`nav-link ${screen.id === aiScreen.id ? "active" : ""}`} onClick={() => navigate(aiScreen.path)}><span>✦</span>{aiScreen.title}<em>YENİ</em></button>{(["YÖNETİM", "FİNANS", "OPERASYON"] as const).map((section) => <div key={section}><p className="nav-kicker">{section}</p>{navGroups.filter((group) => group.section === section).map((group) => <div className={`nav-group ${openGroup === group.id ? "open" : ""}`} key={group.id}><button className={`nav-parent ${screen.groupId === group.id ? "active-parent" : ""}`} onClick={() => setOpenGroup((current) => current === group.id ? "" : group.id)} aria-expanded={openGroup === group.id}><span>{group.icon}</span>{group.label}<b>⌄</b></button>{openGroup === group.id && <div className="nav-children">{group.items.map((item, index) => <div key={item.id}>{item.category && item.category !== group.items[index - 1]?.category && <p>{item.category}</p>}<button className={screen.id === item.id ? "active" : ""} onClick={() => navigate(item.path)}>{item.title}</button></div>)}</div>}</div>)}</div>)}</nav><div className="sidebar-foot"><span>Demo sürüm</span><b>Site360 v2.0</b></div></aside>
    <section className="workspace"><header className="topbar"><button className="menu-toggle" aria-label="Menüyü aç" onClick={() => setMobileOpen(true)}>☰</button><div className="global-search"><span>⌕</span><input aria-label="Kişi ara" placeholder="Kişi Ara..." value={search} onChange={(event) => setSearch(event.target.value)} />{searchResults.length > 0 && <div className="search-results">{searchResults.map((row, index) => <button key={index} onClick={() => navigate("/mesken/kisiler")}><i>{row[2].split(" ").map((name) => name[0]).join("")}</i><span><b>{row[2]}</b><small>{row[0]} · Daire {row[1]}</small></span></button>)}</div>}</div><span className="demo-badge">DEMO</span><button className="top-icon" aria-label="Yardım" onClick={() => setModal({ title: "Site360 yardım", description: "Demo panelde tüm işlemler simülasyon olarak çalışır.", details: [["Kısayol", "Sol menü"], ["Güvenlik", "Gerçek bağlantı yok"], ["Sürüm", "2.0"]] })}>?</button><button className="top-icon notification" aria-label="Bildirimler" onClick={() => navigate("/bildirimler")}>♢<i>4</i></button><div className="profile-wrap"><button className="profile" onClick={() => setProfileOpen((value) => !value)}><span className="avatar">{initialsOf(viewer.displayName)}</span><span><b>{viewer.displayName}</b><small>{ROLE_LABELS[viewer.role] ?? viewer.role}</small></span><b className="chevron">⌄</b></button>{profileOpen && <div className="profile-menu"><div className="profile-menu-head"><b>{viewer.tenantName}</b><small>{viewer.email}</small></div><form method="post" action="/api/auth/cikis"><button type="submit">Çıkış yap</button></form></div>}</div></header>{body}<footer><span>Site360 Demo · Ağustos 2026</span><span>Sunum amacıyla hazırlanmıştır.</span></footer></section>
    {modal && <ActionModal modal={modal} close={() => setModal(null)} notify={notify} />}{toast && <div className="toast"><span>✓</span>{toast}</div>}
  </main>;
}

/**
 * Kök bileşen. Sunucudan gelen tahakkuk anlık görüntüsü tüm ekranlara
 * bağlam üzerinden dağıtılır; D1 yoksa anlık görüntü boş gelir ve ekranlar
 * demo veriye düşer.
 */
export default function Site360App({
  initialPath = "/",
  snapshot,
  viewer,
}: {
  initialPath?: string;
  snapshot: AccrualSnapshot;
  viewer: Viewer;
}) {
  return (
    <LiveDataProvider initialSnapshot={snapshot}>
      <Site360Workspace initialPath={initialPath} viewer={viewer} />
    </LiveDataProvider>
  );
}

"use client";

import { useMemo, useState } from "react";

import { useLiveData } from "../live-data";
import { DataOriginPill, MiniStats, OfflineNotice, PageHead } from "../ui-kit";
import RuleWizard from "./RuleWizard";
import type { ScreenDef } from "../site360-model";
import type { RuleDto, RunDto } from "@/lib/accrual/snapshot";
import { FREQUENCY_LABELS, FREQUENCY_STEP, type Frequency } from "@/lib/accrual/engine";
import { formatCount, formatPercent, formatTry } from "@/lib/format";
import {
  addPeriods,
  comparePeriods,
  formatPeriodTr,
  formatTimestampTr,
  runMomentOf,
} from "@/lib/period";

const TABS = [
  ["rules", "Kurallar"],
  ["history", "Çalıştırma geçmişi"],
  ["scheduler", "Zamanlayıcı"],
] as const;

const TRIGGER_LABELS: Record<string, string> = {
  schedule: "Zamanlanmış",
  catchup: "Telafi",
  manual: "Elle",
  external: "Dış tetikleyici",
};

const STATUS_LABELS: Record<string, string> = {
  success: "Başarılı",
  failed: "Hatalı",
  reversed: "Geri alındı",
};

/** Kuralın bir sonraki tahakkuk anı — gecikmiş dönem varsa o, yoksa gelecek dönem. */
function nextMoment(rule: RuleDto): { period: string; moment: Date; overdue: boolean } | null {
  if (rule.status !== "active") return null;

  if (rule.pendingPeriods.length > 0) {
    const period = rule.pendingPeriods[0];
    return { period, moment: runMomentOf(period, rule.dayOfMonth), overdue: true };
  }

  const step = FREQUENCY_STEP[rule.frequency as Frequency] ?? 1;
  const anchor = rule.lastRunPeriod ?? addPeriods(rule.startPeriod, -step);
  const period = addPeriods(anchor, step);
  if (rule.endPeriod && comparePeriods(period, rule.endPeriod) > 0) return null;

  return { period, moment: runMomentOf(period, rule.dayOfMonth), overdue: false };
}

export default function AutomationScreen({
  screen,
  notify,
}: {
  screen: ScreenDef;
  notify: (message: string) => void;
}) {
  const { snapshot, live, call, refresh, refreshing } = useLiveData();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("rules");
  const [wizard, setWizard] = useState<{ open: boolean; rule: RuleDto | null }>({ open: false, rule: null });
  const [reversal, setReversal] = useState<{ run: RunDto; reason: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RuleDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const rules = snapshot.rules;
  const runs = snapshot.runs;

  const pendingTotal = rules.reduce((carry, rule) => carry + rule.pendingPeriods.length, 0);
  const activeCount = rules.filter((rule) => rule.status === "active").length;

  const upcoming = useMemo(() => {
    const candidates = rules
      .map((rule) => ({ rule, next: nextMoment(rule) }))
      .filter((entry): entry is { rule: RuleDto; next: NonNullable<ReturnType<typeof nextMoment>> } => Boolean(entry.next))
      .sort((left, right) => left.next.moment.getTime() - right.next.moment.getTime());
    return candidates;
  }, [rules]);

  /** Ortak mutasyon sarmalayıcı. `success` boşsa bildirimi çağıran verir. */
  async function run(action: () => Promise<{ ok: boolean; data: Record<string, unknown>; error: string }>, success: string) {
    setBusy(true);
    setError("");
    const result = await action();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return null;
    }
    await refresh();
    if (success) notify(success);
    return result.data;
  }

  async function runRule(rule: RuleDto) {
    const data = await run(
      () => call("/api/tahakkuk/calistir", { method: "POST", body: JSON.stringify({ ruleId: rule.id }) }),
      "",
    );
    if (!data) return;
    const outcomes = (data.outcomes as Array<{ status: string; entryCount: number }>) ?? [];
    const written = outcomes.filter((outcome) => outcome.status === "success");
    notify(
      written.length === 0
        ? `${rule.name}: bekleyen dönem yoktu, yeni kayıt oluşmadı.`
        : `${rule.name}: ${written.length} dönem işlendi, ${written.reduce((carry, outcome) => carry + outcome.entryCount, 0)} kayıt üretildi.`,
    );
  }

  async function runAll() {
    const data = await run(
      () => call("/api/tahakkuk/calistir", { method: "POST", body: JSON.stringify({}) }),
      "",
    );
    if (!data) return;
    const outcomes = (data.outcomes as Array<{ status: string; entryCount: number }>) ?? [];
    const written = outcomes.filter((outcome) => outcome.status === "success");
    notify(
      written.length === 0
        ? "Bekleyen dönem yoktu; hiçbir kayıt üretilmedi."
        : `${written.length} dönem işlendi, ${written.reduce((carry, outcome) => carry + outcome.entryCount, 0)} kayıt üretildi.`,
    );
  }

  async function toggleStatus(rule: RuleDto) {
    const next = rule.status === "active" ? "paused" : "active";
    await run(
      () => call(`/api/tahakkuk/kurallar/${rule.id}`, { method: "PATCH", body: JSON.stringify({ status: next }) }),
      next === "active" ? `${rule.name} etkinleştirildi.` : `${rule.name} duraklatıldı.`,
    );
  }

  async function removeRule(rule: RuleDto, force: boolean) {
    const result = await call(`/api/tahakkuk/kurallar/${rule.id}${force ? "?force=1" : ""}`, { method: "DELETE" });
    if (!result.ok) {
      if (result.data.requiresForce) {
        setConfirmDelete(rule);
        setError(result.error);
        return;
      }
      setError(result.error);
      return;
    }
    setConfirmDelete(null);
    await refresh();
    notify(`${rule.name} silindi.`);
  }

  async function submitReversal() {
    if (!reversal) return;
    const data = await run(
      () =>
        call("/api/tahakkuk/geri-al", {
          method: "POST",
          body: JSON.stringify({ runId: reversal.run.id, reason: reversal.reason }),
        }),
      `${formatPeriodTr(reversal.run.period)} çalıştırması geri alındı.`,
    );
    if (data) setReversal(null);
  }

  if (!live) {
    return (
      <div className="content page-content">
        <PageHead screen={screen} />
        <OfflineNotice reason={snapshot.reason} />
      </div>
    );
  }

  return (
    <div className="content page-content">
      <PageHead
        screen={screen}
        action={
          <div className="panel-actions">
            <button className="secondary" disabled={busy || refreshing} onClick={runAll}>
              {busy ? "Çalışıyor..." : "Bekleyenleri çalıştır"}
            </button>
            <button className="primary" onClick={() => setWizard({ open: true, rule: null })}>
              ＋ Yeni kural
            </button>
          </div>
        }
      />

      <MiniStats
        items={[
          ["Aktif kural", formatCount(activeCount), `${formatCount(rules.length)} tanımlı`],
          [
            "Bekleyen dönem",
            formatCount(pendingTotal),
            pendingTotal > 0 ? "Telafi edilecek" : "Tümü güncel",
          ],
          [
            "Son telafi taraması",
            snapshot.lastCatchUpAt ? formatTimestampTr(snapshot.lastCatchUpAt) : "—",
            "Europe/Istanbul",
          ],
        ]}
      />

      <nav className="tab-bar">
        {TABS.map(([id, label]) => (
          <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {error && <div className="inline-error" role="alert">{error}</div>}

      {confirmDelete && (
        <div className="inline-warning confirm-row">
          <span>
            <b>{confirmDelete.name}</b> geçmişiyle birlikte silinsin mi? Ürettiği tüm fişler geri alınmış işaretlenir.
          </span>
          <div>
            <button className="secondary" onClick={() => { setConfirmDelete(null); setError(""); }}>Vazgeç</button>
            <button className="danger" onClick={() => removeRule(confirmDelete, true)}>Geçmişiyle sil</button>
          </div>
        </div>
      )}

      {tab === "rules" && (
        <article className="panel table-panel">
          <div className="panel-title">
            <div>
              <h3>Otomatik işlem kuralları</h3>
              <p>Her kural, artış endeksinden okuduğu oranla dönem dönem tahakkuk üretir.</p>
            </div>
            <DataOriginPill live />
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Kural</th>
                  <th>Yön</th>
                  <th>Hedef</th>
                  <th>Sıklık</th>
                  <th>Oran kaynağı</th>
                  <th>Güncel tutar</th>
                  <th>Sonraki</th>
                  <th>Durum</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => {
                  const next = nextMoment(rule);
                  return (
                    <tr key={rule.id}>
                      <td>
                        <b>{rule.name}</b>
                        <small className="cell-sub">{rule.category}</small>
                      </td>
                      <td>{rule.direction === "income" ? "Gelir" : "Gider"}</td>
                      <td>
                        {rule.targetType === "all-units"
                          ? "Tüm meskenler"
                          : rule.targetType === "current-account"
                            ? rule.targetRef
                            : rule.targetRef || "—"}
                      </td>
                      <td>{FREQUENCY_LABELS[rule.frequency as Frequency] ?? rule.frequency} · {rule.dayOfMonth}.</td>
                      <td>
                        {rule.rateMode === "index"
                          ? `${rule.indexCode ?? "Endeks"} · ${formatPercent(rule.currentRate, 2)}`
                          : rule.rateMode === "manual"
                            ? `Elle · ${formatPercent(rule.manualRate, 2)}`
                            : "Artış yok"}
                      </td>
                      <td>{formatTry(rule.currentAmount)}</td>
                      <td>
                        {next ? (
                          <>
                            {formatPeriodTr(next.period)}
                            <small className={`cell-sub ${next.overdue ? "overdue" : ""}`}>
                              {next.overdue ? "gecikmiş — bekliyor" : formatTimestampTr(next.moment.toISOString())}
                            </small>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <span className={`status ${rule.status === "active" ? "success" : "warning"}`}>
                          {rule.status === "active" ? "Aktif" : "Duraklatıldı"}
                        </span>
                      </td>
                      <td className="row-actions">
                        <button className="row-action" disabled={busy} onClick={() => runRule(rule)}>Çalıştır</button>
                        <button className="row-action" onClick={() => setWizard({ open: true, rule })}>Düzenle</button>
                        <button className="row-action" disabled={busy} onClick={() => toggleStatus(rule)}>
                          {rule.status === "active" ? "Duraklat" : "Etkinleştir"}
                        </button>
                        <button className="row-action danger" disabled={busy} onClick={() => removeRule(rule, false)}>Sil</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rules.length === 0 && (
              <div className="empty-state">
                <b>Henüz kural yok</b>
                <span>&quot;Yeni kural&quot; ile 4 adımlı sihirbazı başlatın.</span>
              </div>
            )}
          </div>
        </article>
      )}

      {tab === "history" && (
        <article className="panel table-panel">
          <div className="panel-title">
            <div>
              <h3>Çalıştırma geçmişi</h3>
              <p>Her satır tek bir dönemin tahakkukudur. Geri alma fişleri siler değil, iptal eder.</p>
            </div>
            <DataOriginPill live />
          </div>

          {reversal && (
            <div className="reversal-form">
              <div>
                <b>{reversal.run.ruleName} · {formatPeriodTr(reversal.run.period)}</b>
                <small>{formatCount(reversal.run.entryCount)} kayıt iptal edilecek, dönem yeniden çalıştırılabilir olacak.</small>
              </div>
              <input
                value={reversal.reason}
                placeholder="Geri alma gerekçesi (zorunlu)"
                onChange={(event) => setReversal((current) => (current ? { ...current, reason: event.target.value } : current))}
              />
              <button className="secondary" onClick={() => setReversal(null)}>Vazgeç</button>
              <button className="danger" disabled={busy || reversal.reason.trim().length < 3} onClick={submitReversal}>
                Geri al
              </button>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Dönem</th>
                  <th>Kural</th>
                  <th>Tetikleyici</th>
                  <th>Uygulanan artış</th>
                  <th>Birim tutar</th>
                  <th>Kayıt</th>
                  <th>Toplam</th>
                  <th>Zaman</th>
                  <th>Durum</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((entry) => (
                  <tr key={entry.id} className={entry.status === "reversed" ? "muted-row" : ""}>
                    <td>{formatPeriodTr(entry.period)}</td>
                    <td>{entry.ruleName}</td>
                    <td>{TRIGGER_LABELS[entry.trigger] ?? entry.trigger}</td>
                    <td>{formatPercent(entry.appliedRate, 2)}</td>
                    <td>{formatTry(entry.unitAmount)}</td>
                    <td>{formatCount(entry.entryCount)}</td>
                    <td>{formatTry(entry.totalAmount)}</td>
                    <td>{formatTimestampTr(entry.finishedAt)}</td>
                    <td>
                      <span className={`status ${entry.status === "success" ? "success" : "warning"}`}>
                        {STATUS_LABELS[entry.status] ?? entry.status}
                      </span>
                      {entry.status === "reversed" && entry.reversedReason && (
                        <small className="cell-sub">{entry.reversedReason}</small>
                      )}
                      {entry.status === "failed" && entry.error && <small className="cell-sub">{entry.error}</small>}
                    </td>
                    <td>
                      {entry.status === "success" ? (
                        <button className="row-action danger" onClick={() => setReversal({ run: entry, reason: "" })}>
                          Geri al
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {runs.length === 0 && (
              <div className="empty-state">
                <b>Henüz çalıştırma yok</b>
                <span>Bir kural oluşturduğunuzda ilk tahakkuk anı geldiğinde burada görünür.</span>
              </div>
            )}
          </div>
        </article>
      )}

      {tab === "scheduler" && (
        <div className="scheduler-layout">
          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Zamanlama</h3>
                <p>Tahakkuk anı: her dönemin belirlenen günü saat 03:00, Europe/Istanbul.</p>
              </div>
              <DataOriginPill live />
            </div>

            <div className="definition-meta">
              <div><span>Aktif kural</span><b>{formatCount(activeCount)}</b></div>
              <div><span>Bekleyen dönem</span><b>{formatCount(pendingTotal)}</b></div>
              <div><span>Son tarama</span><b>{snapshot.lastCatchUpAt ? formatTimestampTr(snapshot.lastCatchUpAt) : "—"}</b></div>
              <div><span>Şu anki dönem</span><b>{formatPeriodTr(snapshot.currentPeriod)}</b></div>
            </div>

            <div className="run-timeline">
              {upcoming.map(({ rule, next }) => (
                <div key={rule.id} className={next.overdue ? "overdue" : ""}>
                  <b>{formatPeriodTr(next.period)}</b>
                  <span>{rule.name}</span>
                  <small>
                    {next.overdue
                      ? `Tahakkuk anı geçti (${formatTimestampTr(next.moment.toISOString())}) — ilk taramada işlenecek`
                      : formatTimestampTr(next.moment.toISOString())}
                  </small>
                </div>
              ))}
              {upcoming.length === 0 && (
                <div className="empty-state">
                  <b>Planlanmış tahakkuk yok</b>
                  <span>Aktif kural bulunmuyor veya tüm kurallar bitiş dönemini geçmiş.</span>
                </div>
              )}
            </div>
          </article>

          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Nasıl tetikleniyor?</h3>
                <p>İki katman birlikte çalışır; ikisi de aynı idempotent motoru çağırır.</p>
              </div>
            </div>

            <ol className="mechanism-list">
              <li>
                <b>Telafi taraması</b>
                <span>
                  Her sayfa isteğinde eksik dönem kontrol edilir ve tahakkuk anı geçmiş her dönem sırayla kapatılır.
                  Sunucu aylarca kapalı kalsa bile hiçbir dönem atlanmaz. Aynı dönem ikinci kez yazılamaz: dönem kilidi
                  veritabanı düzeyinde benzersizdir.
                </span>
              </li>
              <li>
                <b>Dış tetikleyici</b>
                <span>
                  Tam saatli çalışma için <code>POST /api/tahakkuk/run</code> ucu, <code>x-tahakkuk-secret</code> başlığıyla
                  çağrılır. Önerilen cron: <code>0 3 1 * *</code> (Europe/Istanbul). Gizli anahtar tanımlı değilse uç
                  isteği reddeder.
                </span>
              </li>
            </ol>

            <p className="hint-line">
              Bu barındırma katmanında Cloudflare Cron Trigger tanımlanamadığı için tam saat garantisi dış tetikleyiciden
              gelir; telafi taraması ise tetikleyici hiç çalışmasa bile dönemin atlanmamasını sağlar.
            </p>
          </article>
        </div>
      )}

      {wizard.open && (
        <RuleWizard
          initial={wizard.rule}
          indexes={snapshot.indexes}
          units={snapshot.units}
          onClose={() => setWizard({ open: false, rule: null })}
          onSaved={async (message) => {
            setWizard({ open: false, rule: null });
            await refresh();
            notify(message);
          }}
        />
      )}
    </div>
  );
}
